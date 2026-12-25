import Papa from "papaparse";
import {
  buildPackagingCatalog,
  calculatePackaging,
  computeLineNeed,
  inferCalcRule,
  parsePastedPlans,
} from "./packaging.mjs";

const PAGE_SIZE = 50;
const numFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const fmt = (n) => (Number.isFinite(Number(n)) ? numFmt.format(Number(n)) : "—");

function formatTime(raw) {
  if (!raw) return "—";
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? raw.replace(" ", "T") + "Z"
    : raw;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

function ruleBadge(rule, tag) {
  const mode = typeof rule === "string" ? rule : rule?.mode;
  const label = typeof rule === "string" ? rule : rule?.label || "—";
  const color =
    mode === "per_piece"
      ? "blue"
      : mode === "per_box"
        ? "green"
        : mode === "zero"
          ? "purple"
          : "orange";
  return tag(label, color);
}

// Keep UI state across page re-renders in the same session.
let viewState = {
  tab: "calc",
  plans: [{ project: "", id: "", qty: null }],
  bomSearch: "",
  bomProject: "",
  bomCategory: "",
  bomPage: 1,
};

export function mountPackaging(
  root,
  { esc, opt, btn, tag, show, field, notice, detail, download, toast, canEdit, api },
) {
  const doc = root.ownerDocument;
  const dialog = doc.querySelector("dialog");
  const closeDialog = () => dialog?.open && dialog.close();
  const blankPlan = () => ({ project: "", id: "", qty: null });

  let rows = [];
  let catalog = buildPackagingCatalog([]);
  let loading = true;
  let loadError = "";
  let reqSeq = 0;
  const selectedIds = new Set();

  if (!viewState.plans.length) viewState.plans = [blankPlan()];

  const isAlive = () => root.isConnected && root.dataset.packToken === token;
  const token = String(Date.now() + "-" + Math.random());
  root.dataset.packToken = token;

  async function reload(showToast = false) {
    const seq = ++reqSeq;
    loading = true;
    loadError = "";
    draw();
    try {
      const res = await api.list();
      if (!isAlive() || seq !== reqSeq) return;
      rows = Array.isArray(res?.rows) ? res.rows : [];
      catalog = buildPackagingCatalog(rows);
      const validIds = new Set(rows.map((r) => r.id));
      for (const id of [...selectedIds]) {
        if (!validIds.has(id)) selectedIds.delete(id);
      }
      if (showToast && toast) toast(`已同步 ${rows.length} 条包装 BOM 记录`);
    } catch (e) {
      if (!isAlive() || seq !== reqSeq) return;
      loadError = e.message || "加载包装 BOM 失败";
    } finally {
      if (!isAlive() || seq !== reqSeq) return;
      loading = false;
      draw();
    }
  }

  function applyLocalRow(mode, rowOrId) {
    if (mode === "create") {
      rows = [...rows, rowOrId];
    } else if (mode === "update") {
      rows = rows.map((r) => (r.id === rowOrId.id ? rowOrId : r));
    } else if (mode === "delete") {
      rows = rows.filter((r) => r.id !== rowOrId);
      selectedIds.delete(rowOrId);
    } else if (mode === "batchDelete") {
      const removed = new Set(rowOrId);
      rows = rows.filter((r) => !removed.has(r.id));
      for (const id of removed) selectedIds.delete(id);
    }
    rows.sort(
      (a, b) =>
        a.project.localeCompare(b.project, "zh-CN") ||
        a.customer_code.localeCompare(b.customer_code, "zh-CN") ||
        a.sku.localeCompare(b.sku, "zh-CN") ||
        a.package_code.localeCompare(b.package_code, "zh-CN") ||
        Number(a.id) - Number(b.id),
    );
    catalog = buildPackagingCatalog(rows);
  }

  function statsHtml() {
    return (
      '<section class="stats">' +
      `<div class="tone-card box stat"><small>项目数量</small><b>${catalog.projects.length}</b><span>来自数据库 BOM 表</span></div>` +
      `<div class="tone-card box stat"><small>产品方案</small><b>${catalog.products.size}</b><span>按项目/客户码/内部码区分</span></div>` +
      `<div class="tone-card box stat"><small>包材种类</small><b>${catalog.count}</b><span>唯一包装编码数</span></div>` +
      `<div class="tone-card box stat"><small>BOM 明细行</small><b>${rows.length}</b><span>${catalog.warnings.length ? `存在 ${catalog.warnings.length} 项数据告警` : "数据校验正常"}</span></div>` +
      "</section>"
    );
  }

  function warningsHtml() {
    if (!catalog.warnings.length) return "";
    return (
      '<section class="tone-card box stack"><div class="between">' +
      `<div class="row">${tag("数据告警 " + catalog.warnings.length, "orange")}<span>以下记录存在重复或字段异常，涉及的产品将暂停计算</span></div>` +
      (viewState.tab !== "bom" ? btn("去 BOM 管理修复", "packTab:bom", "flat") : "") +
      "</div>" +
      `<details><summary>展开查看告警详情</summary>${catalog.warnings.map((w) => `<p class="muted">${esc(w)}</p>`).join("")}</details>` +
      "</section>"
    );
  }

  function tabsHtml() {
    const items = [
      ["calc", "配料计算"],
      ["bom", `包装 BOM 管理（${rows.length}）`],
    ];
    return (
      '<div class="tabs pack-tabs" role="tablist">' +
      items
        .map(
          ([key, label]) =>
            `<button type="button" role="tab" aria-selected="${viewState.tab === key}" data-a="packTab:${key}" class="tone-btn ${viewState.tab === key ? "selected" : ""}" data-variant="ghost">${label}</button>`,
        )
        .join("") +
      "</div>"
    );
  }

  function selectHtml(key, items, value, label) {
    return (
      `<label>${label}<select class="tone-input" data-key="${key}">` +
      items.map(([v, t]) => opt(v, t, value)).join("") +
      "</select></label>"
    );
  }

  function planLineHtml(p, i) {
    const choices = [...catalog.products.values()].filter(
      (x) => !p.project || x.project === p.project,
    );
    return (
      `<div class="pack-line" data-index="${i}">` +
      selectHtml(
        "project",
        [["", "全部/选择项目"], ...catalog.projects.map((v) => [v, v])],
        p.project,
        `项目 ${i + 1}`,
      ) +
      selectHtml(
        "id",
        [
          ["", "选择产品"],
          ...choices.map((x) => [
            x.id,
            (x.errors.length ? "[异常] " : "") +
              x.name +
              " ｜ " +
              x.customer +
              " / " +
              x.sku +
              (!p.project ? "（" + x.project + "）" : ""),
          ]),
        ],
        p.id,
        "产品名称 · 客户编码 / 内部编码",
      ) +
      `<label>计划数量（件）<input class="tone-input" type="number" min="0" step="1" placeholder="请输入" value="${p.qty == null ? "" : esc(p.qty)}"></label>` +
      btn("移除", "packRemove:" + i, "flat") +
      "</div>"
    );
  }

  function drawCalcTab() {
    if (!rows.length) {
      return (
        '<section class="tone-card box stack">' +
        notice(
          "当前数据库 packaging_bom 表暂无数据。上传完整包装 BOM 表至 D1 数据库后点击「刷新」，或在「包装 BOM 管理」中手动新增。",
        ) +
        '<div class="row">' +
        btn("刷新数据", "packReload") +
        (canEdit ? btn("新增 BOM 记录", "packNew", "primary") : "") +
        "</div></section>"
      );
    }

    return (
      '<section class="tone-card box stack"><div class="between"><h2>配料计划</h2><div class="row">' +
      btn("刷新 BOM", "packReload") +
      btn("批量粘贴计划", "packPaste") +
      btn("清空计划", "packClear", "flat") +
      btn("添加产品", "packAdd", "primary") +
      "</div></div>" +
      '<p class="muted">系统根据 BOM 字段自动判定计料方式：单箱 1 件或单件用量为整数倍（如单箱 100 件用 100 个）时<strong>按件折算</strong>，其余<strong>按箱配套</strong>（向上取整箱数 × 每箱用量）。每项向上取整后按包装编码合并。</p>' +
      viewState.plans.map(planLineHtml).join("") +
      '</section><div id="packResult" aria-live="polite"></div>'
    );
  }

  function updateCalcResult() {
    const out = root.querySelector("#packResult");
    if (!out) return;
    out.onclick = null;
    try {
      const { totals, details } = calculatePackaging(catalog, viewState.plans);
      const totalHeaders = [
        "包装编码",
        "包装名称",
        "类别",
        "规格",
        "需求数量",
        "涉及产品数",
        "所属项目",
      ];
      const totalRows = totals.map((r) => [
        r.code,
        r.title,
        r.kind || "—",
        r.spec || "—",
        r.need,
        r.products.size,
        [...r.projects].join("、"),
      ]);
      const detailHeaders = [
        "项目",
        "产品",
        "客户编码",
        "内部编码",
        "计划件数",
        "包装编码",
        "包装名称",
        "单箱数量",
        "使用数量",
        "计料方式",
        "箱数",
        "理论用量",
        "计算过程",
        "需求数量",
      ];
      const detailRows = details.map((r) => [
        r.project,
        r.name,
        r.customer,
        r.sku,
        r.qty,
        r.code,
        r.title,
        r.capacity,
        r.usage,
        r.ruleLabel,
        r.boxes,
        Number(r.theoretical.toFixed(4)),
        r.formula,
        r.need,
      ]);

      const renderTable = (headers, dataRows, htmlIdx = -1, badgeCol = -1) =>
        '<div class="scroll"><table><thead><tr>' +
        headers.map((h) => `<th>${h}</th>`).join("") +
        "</tr></thead><tbody>" +
        dataRows
          .map(
            (row) =>
              "<tr>" +
              row
                .map((v, col) =>
                  col === htmlIdx
                    ? `<td><strong>${esc(v)}</strong></td>`
                    : col === badgeCol
                      ? `<td>${ruleBadge(
                          v === "按件折算"
                            ? { mode: "per_piece", label: v }
                            : v === "按箱配套"
                              ? { mode: "per_box", label: v }
                              : { mode: "zero", label: v },
                          tag,
                        )}</td>`
                      : `<td>${esc(v)}</td>`,
                )
                .join("") +
              "</tr>",
          )
          .join("") +
        "</tbody></table></div>";

      const exports = [
        ["合并需求", totalHeaders, totalRows],
        ["计算明细", detailHeaders, detailRows],
      ];

      out.innerHTML =
        '<div class="stack">' +
        `<section class="tone-card box stack"><div class="between"><h2>合并需求 · ${totalRows.length} 项</h2>` +
        (totalRows.length ? btn("导出 CSV", "packCsv:0") : "") +
        "</div>" +
        (totalRows.length
          ? renderTable(totalHeaders, totalRows, 4, -1)
          : notice("当前计划没有大于 0 的包材需求")) +
        "</section>" +
        `<section class="tone-card box stack"><div class="between"><h2>计算明细 · ${detailRows.length} 行</h2>` +
        (detailRows.length ? btn("导出 CSV", "packCsv:1") : "") +
        "</div>" +
        (detailRows.length
          ? renderTable(detailHeaders, detailRows, 13, 9)
          : notice("请先选择产品并输入计划数量")) +
        "</section></div>";

      out.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (!a?.startsWith("packCsv:")) return;
        const [name, headers, csvRows] = exports[Number(a.split(":")[1])];
        download(
          `包装配料-${name}.csv`,
          "\uFEFF" + Papa.unparse([headers, ...csvRows], { escapeFormulae: true }),
        );
      };
    } catch (e) {
      out.innerHTML = `<section class="tone-card box">${notice(esc(e.message))}</section>`;
    }
  }

  function filteredBomRows() {
    const keyword = viewState.bomSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (viewState.bomProject && r.project !== viewState.bomProject)
        return false;
      if (viewState.bomCategory && r.category !== viewState.bomCategory)
        return false;
      if (!keyword) return true;
      return [
        r.project,
        r.customer_code,
        r.sku,
        r.product_name,
        r.package_code,
        r.package_name,
        r.category,
        r.spec,
      ].some((v) => String(v || "").toLowerCase().includes(keyword));
    });
  }

  function drawBomTab() {
    const filtered = filteredBomRows();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (viewState.bomPage > totalPages) viewState.bomPage = totalPages;
    if (viewState.bomPage < 1) viewState.bomPage = 1;
    const start = (viewState.bomPage - 1) * PAGE_SIZE;
    const pageRows = filtered.slice(start, start + PAGE_SIZE);
    const allPageChecked =
      pageRows.length > 0 && pageRows.every((r) => selectedIds.has(r.id));

    return (
      '<section class="tone-card box stack">' +
      '<div class="between wrap"><h2>包装 BOM 明细</h2><div class="row wrap">' +
      btn("刷新", "packReload") +
      btn("导出 CSV", "packBomCsv") +
      (canEdit && selectedIds.size
        ? btn(`批量删除（${selectedIds.size}）`, "packBatchDel", "danger")
        : "") +
      (canEdit ? btn("新增 BOM", "packNew", "primary") : "") +
      "</div></div>" +
      '<div class="pack-filters">' +
      `<input class="tone-input" id="packBomSearch" type="search" placeholder="搜索项目 / 客户编码 / 内部编码 / 产品 / 包材 / 规格" value="${esc(viewState.bomSearch)}">` +
      `<select class="tone-input" id="packBomProject" aria-label="筛选项目">${opt("", "全部项目", viewState.bomProject)}${catalog.projects.map((p) => opt(p, p, viewState.bomProject)).join("")}</select>` +
      `<select class="tone-input" id="packBomCategory" aria-label="筛选类别">${opt("", "全部类别", viewState.bomCategory)}${catalog.categories.map((c) => opt(c, c, viewState.bomCategory)).join("")}</select>` +
      "</div>" +
      (pageRows.length
        ? '<div class="scroll"><table><thead><tr>' +
          (canEdit
            ? `<th><input type="checkbox" id="packCheckAll" aria-label="全选当前页" ${allPageChecked ? "checked" : ""}></th>`
            : "") +
          "<th>项目名称</th><th>客户编码</th><th>内部编码</th><th>产品名称</th><th>包装编码</th><th>包装名称</th><th>类别</th><th>规格</th><th>单箱数量</th><th>使用数量</th><th>自动计料</th><th>更新信息</th>" +
          (canEdit ? "<th>操作</th>" : "") +
          "</tr></thead><tbody>" +
          pageRows
            .map((r) => {
              const rule = inferCalcRule(r);
              return (
                "<tr>" +
                (canEdit
                  ? `<td><input type="checkbox" data-pack-id="${esc(r.id)}" ${selectedIds.has(r.id) ? "checked" : ""} aria-label="选择记录 ${esc(r.id)}"></td>`
                  : "") +
                `<td>${esc(r.project)}</td>` +
                `<td>${esc(r.customer_code)}</td>` +
                `<td>${esc(r.sku)}</td>` +
                `<td>${esc(r.product_name)}</td>` +
                `<td><code>${esc(r.package_code)}</code></td>` +
                `<td>${esc(r.package_name)}</td>` +
                `<td>${esc(r.category || "—")}</td>` +
                `<td>${esc(r.spec || "—")}</td>` +
                `<td>${fmt(r.capacity)}</td>` +
                `<td>${fmt(r.usage)}</td>` +
                `<td title="${esc(rule.reason)}">${ruleBadge(rule, tag)}</td>` +
                `<td class="muted">${esc(r.updated_by || "—")}<br><small>${esc(formatTime(r.updated_at))}</small></td>` +
                (canEdit
                  ? `<td class="row nowrap">${btn("编辑", "packEdit:" + r.id, "flat")}${btn("复制", "packClone:" + r.id, "flat")}${btn("删除", "packDel:" + r.id, "flat")}</td>`
                  : "") +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>"
        : notice(
            rows.length
              ? "没有符合筛选条件的包装 BOM 记录"
              : "数据库暂无包装 BOM 记录",
          )) +
      `<div class="between"><span class="muted">共 ${filtered.length} 条记录` +
      (filtered.length !== rows.length ? `（全库 ${rows.length} 条）` : "") +
      ` · 第 ${viewState.bomPage} / ${totalPages} 页</span>` +
      (totalPages > 1
        ? '<div class="row">' +
          btn("上一页", "packPage:" + (viewState.bomPage - 1), viewState.bomPage <= 1 ? "flat" : "") +
          btn("下一页", "packPage:" + (viewState.bomPage + 1), viewState.bomPage >= totalPages ? "flat" : "") +
          "</div>"
        : "") +
      "</div></section>"
    );
  }

  function draw() {
    if (!isAlive()) return;
    let bodyHtml = "";
    if (loading && !rows.length) {
      bodyHtml = `<section class="tone-card box">${notice("正在从数据库加载包装 BOM 表…")}</section>`;
    } else if (loadError) {
      bodyHtml =
        `<section class="tone-card box stack">${notice(esc(loadError))}` +
        `<div>${btn("重试加载", "packReload", "primary")}</div></section>`;
    } else {
      bodyHtml =
        statsHtml() +
        warningsHtml() +
        (viewState.tab === "bom" ? drawBomTab() : drawCalcTab());
    }

    root.innerHTML = `<div class="stack">${tabsHtml()}${bodyHtml}</div>`;
    if (!loading && !loadError && viewState.tab === "calc" && rows.length) {
      updateCalcResult();
    }
    bindEvents();
  }

  function openBomForm(initial = null, isClone = false) {
    const isEdit = Boolean(initial?.id) && !isClone;
    const v = initial || {
      project: viewState.bomProject || "",
      customer_code: "",
      sku: "",
      product_name: "",
      package_code: "",
      package_name: "",
      category: viewState.bomCategory || "",
      spec: "",
      capacity: "",
      usage: "",
    };
    const projectList = catalog.projects
      .map((p) => `<option value="${esc(p)}"></option>`)
      .join("");
    const categoryList = catalog.categories
      .map((c) => `<option value="${esc(c)}"></option>`)
      .join("");

    const formHtml =
      `<datalist id="packProjectsList">${projectList}</datalist>` +
      `<datalist id="packCategoriesList">${categoryList}</datalist>` +
      '<div class="pack-form-grid">' +
      field("项目名称", "project", "text", v.project, 'list="packProjectsList" required') +
      field("客户编码", "customer_code", "text", v.customer_code, "required") +
      field("内部编码", "sku", "text", v.sku, "required") +
      field("产品名称", "product_name", "text", v.product_name, "required") +
      field("包装编码", "package_code", "text", isClone ? "" : v.package_code, "required") +
      field("包装名称", "package_name", "text", isClone ? "" : v.package_name, "required") +
      field("包装类别（选填）", "category", "text", v.category, 'list="packCategoriesList"') +
      field("包装规格（选填）", "spec", "text", v.spec) +
      field("单箱包装数量", "capacity", "number", v.capacity, 'min="0.0001" step="any" required') +
      field("使用数量", "usage", "number", v.usage, 'min="0" step="any" required') +
      "</div>" +
      '<div id="packRulePreview" class="notice">填写单箱包装数量和使用数量后，自动预览计料方式与示例用量。</div>';

    show(
      isEdit
        ? `编辑包装 BOM #${initial.id}`
        : isClone
          ? "复制新增包装 BOM"
          : "新增包装 BOM",
      formHtml,
      async (data) => {
        const res = isEdit
          ? await api.update(initial.id, data)
          : await api.create(data);
        applyLocalRow(isEdit ? "update" : "create", res.row);
        closeDialog();
        draw();
        toast?.(isEdit ? "包装 BOM 已更新" : "包装 BOM 已新增");
      },
      isEdit ? "保存修改" : "确认新增",
    );

    const form = dialog?.querySelector("form");
    const preview = dialog?.querySelector("#packRulePreview");
    const updatePreview = () => {
      if (!form || !preview) return;
      const cap = form.elements.capacity.valueAsNumber;
      const usage = form.elements.usage.valueAsNumber;
      const rule = inferCalcRule({ capacity: cap, usage });
      if (rule.mode === "invalid") {
        preview.textContent = "请输入有效的单箱包装数量（>0）和使用数量（>=0）。";
        return;
      }
      const sampleQty = cap > 0 ? Math.ceil(cap) + 1 : 101;
      const calc = computeLineNeed({ capacity: cap, usage }, sampleQty);
      preview.innerHTML =
        `自动判定：${ruleBadge(rule, tag)} · ${esc(rule.reason)}` +
        `<br><span class="muted">示例：计划 ${fmt(sampleQty)} 件 → ${esc(calc.formula)} = <strong>${fmt(calc.need)}</strong>（${fmt(calc.boxes)} 箱）</span>`;
    };
    if (form) {
      form.addEventListener("input", updatePreview);
      updatePreview();
    }
  }

  function openDeleteConfirm(row) {
    show(
      `删除包装 BOM #${row.id}`,
      detail(
        ["项目名称", row.project],
        ["产品", `${row.product_name}（${row.customer_code} / ${row.sku}）`],
        ["包材", `${row.package_name}（${row.package_code}）`],
        ["单箱 / 用量", `${fmt(row.capacity)} / ${fmt(row.usage)}`],
      ) + notice("删除后将立即从数据库移除，并影响后续配料计算。"),
      async () => {
        await api.remove(row.id);
        applyLocalRow("delete", row.id);
        closeDialog();
        draw();
        toast?.("已删除包装 BOM 记录");
      },
      "确认删除",
    );
  }

  function openBatchDeleteConfirm() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    show(
      "批量删除包装 BOM",
      notice(`确认删除选中的 ${ids.length} 条包装 BOM 记录？删除后无法撤销。`),
      async () => {
        const res = await api.batchDelete(ids);
        applyLocalRow("batchDelete", ids);
        closeDialog();
        draw();
        toast?.(`已删除 ${res.deleted ?? ids.length} 条包装 BOM 记录`);
      },
      "确认批量删除",
    );
  }

  function openPastePlansModal() {
    show(
      "批量粘贴配料计划",
      notice(
        "每行一条计划，支持从表格复制粘贴（制表符或逗号分隔）：<br>• 2 列：<code>内部编码或客户编码, 数量</code><br>• 3 列：<code>项目名称, 编码, 数量</code><br>• 4 列：<code>项目名称, 客户编码, 内部编码, 数量</code>",
      ) +
        '<label>计划明细<textarea class="tone-input pack-textarea" name="raw" rows="8" placeholder="AF-3101, 120&#10;AF-3102, 50"></textarea></label>',
      async ({ raw }) => {
        const nextPlans = parsePastedPlans(catalog, raw);
        viewState.plans = nextPlans;
        closeDialog();
        draw();
        toast?.(`已载入 ${nextPlans.length} 项配料计划`);
      },
      "解析并填入",
    );
  }

  function exportBomCsv() {
    const filtered = filteredBomRows();
    if (!filtered.length) {
      toast?.("没有可导出的记录");
      return;
    }
    const headers = [
      "ID",
      "项目名称",
      "客户编码",
      "内部编码",
      "产品名称",
      "包装编码",
      "包装名称",
      "包装类别",
      "包装规格",
      "单箱包装数量",
      "使用数量",
      "自动计料方式",
      "更新人",
      "更新时间",
    ];
    const csvRows = filtered.map((r) => [
      r.id,
      r.project,
      r.customer_code,
      r.sku,
      r.product_name,
      r.package_code,
      r.package_name,
      r.category,
      r.spec,
      r.capacity,
      r.usage,
      inferCalcRule(r).label,
      r.updated_by,
      r.updated_at,
    ]);
    download(
      "包装BOM清单.csv",
      "\uFEFF" + Papa.unparse([headers, ...csvRows], { escapeFormulae: true }),
    );
  }

  function bindEvents() {
    const searchInput = root.querySelector("#packBomSearch");
    if (searchInput) {
      let composing = false;
      const applySearch = (target) => {
        viewState.bomSearch = target.value;
        viewState.bomPage = 1;
        const pos = target.selectionStart;
        draw();
        const next = root.querySelector("#packBomSearch");
        if (next) {
          next.focus();
          try {
            next.setSelectionRange(pos, pos);
          } catch {}
        }
      };
      searchInput.oncompositionstart = () => {
        composing = true;
      };
      searchInput.oncompositionend = (e) => {
        composing = false;
        applySearch(e.target);
      };
      searchInput.oninput = (e) => {
        if (composing || e.isComposing) return;
        applySearch(e.target);
      };
    }
    const projSel = root.querySelector("#packBomProject");
    if (projSel) {
      projSel.onchange = (e) => {
        viewState.bomProject = e.target.value;
        viewState.bomPage = 1;
        draw();
      };
    }
    const catSel = root.querySelector("#packBomCategory");
    if (catSel) {
      catSel.onchange = (e) => {
        viewState.bomCategory = e.target.value;
        viewState.bomPage = 1;
        draw();
      };
    }
    const checkAll = root.querySelector("#packCheckAll");
    if (checkAll) {
      checkAll.onchange = (e) => {
        const filtered = filteredBomRows();
        const start = (viewState.bomPage - 1) * PAGE_SIZE;
        const pageRows = filtered.slice(start, start + PAGE_SIZE);
        for (const r of pageRows) {
          if (e.target.checked) selectedIds.add(r.id);
          else selectedIds.delete(r.id);
        }
        draw();
      };
    }
    for (const box of root.querySelectorAll("input[data-pack-id]")) {
      box.onchange = (e) => {
        const id = Number(e.target.dataset.packId);
        if (e.target.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        draw();
      };
    }
  }

  root.onclick = (e) => {
    const [action, arg] =
      e.target.closest("[data-a]")?.dataset.a?.split(":") || [];
    if (!action) return;
    if (action === "packTab") {
      viewState.tab = arg === "bom" ? "bom" : "calc";
      draw();
    } else if (action === "packReload") {
      reload(true);
    } else if (action === "packAdd") {
      viewState.plans.push(blankPlan());
      draw();
      root.querySelector(".pack-line:last-child select")?.focus();
    } else if (action === "packRemove") {
      viewState.plans.splice(Number(arg), 1);
      if (!viewState.plans.length) viewState.plans.push(blankPlan());
      draw();
    } else if (action === "packClear") {
      viewState.plans = [blankPlan()];
      draw();
    } else if (action === "packPaste") {
      openPastePlansModal();
    } else if (action === "packNew" && canEdit) {
      openBomForm();
    } else if (action === "packEdit" && canEdit) {
      const row = rows.find((r) => String(r.id) === String(arg));
      if (row) openBomForm(row, false);
    } else if (action === "packClone" && canEdit) {
      const row = rows.find((r) => String(r.id) === String(arg));
      if (row) openBomForm(row, true);
    } else if (action === "packDel" && canEdit) {
      const row = rows.find((r) => String(r.id) === String(arg));
      if (row) openDeleteConfirm(row);
    } else if (action === "packBatchDel" && canEdit) {
      openBatchDeleteConfirm();
    } else if (action === "packBomCsv") {
      exportBomCsv();
    } else if (action === "packPage") {
      const next = Number(arg);
      if (next >= 1) {
        viewState.bomPage = next;
        draw();
      }
    }
  };

  root.oninput = ({ target }) => {
    if (target.tagName !== "INPUT") return;
    const lineEl = target.closest(".pack-line");
    if (!lineEl) return;
    viewState.plans[Number(lineEl.dataset.index)].qty =
      target.value === "" ? null : target.valueAsNumber;
    updateCalcResult();
  };

  root.onchange = ({ target }) => {
    if (target.tagName !== "SELECT") return;
    const lineEl = target.closest(".pack-line");
    if (!lineEl) return;
    const i = Number(lineEl.dataset.index);
    if (target.dataset.key === "project") {
      viewState.plans[i] = { ...blankPlan(), project: target.value };
      lineEl.outerHTML = planLineHtml(viewState.plans[i], i);
    } else if (target.dataset.key === "id") {
      const selected = catalog.products.get(target.value);
      viewState.plans[i].id = target.value;
      if (selected && !viewState.plans[i].project) {
        viewState.plans[i].project = selected.project;
        lineEl.outerHTML = planLineHtml(viewState.plans[i], i);
      }
    }
    updateCalcResult();
  };

  reload(false);
}
