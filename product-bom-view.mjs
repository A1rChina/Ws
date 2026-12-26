import {
  buildProductBomCatalog,
  calculateUnifiedBom,
  inferBomRule,
  normalizeProductBomRow,
} from "./product-bom.mjs";

const PAGE_SIZE = 50;
const numFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const fmtNum = (n) => (Number.isFinite(Number(n)) ? numFmt.format(Number(n)) : "—");

let state = {
  tab: "bom",
  search: "",
  project: "",
  mode: "",
  page: 1,
  plans: [{ project: "", key: "", qty: "" }],
  showCalcDetails: false,
};

export function mountProductBom(
  root,
  {
    esc,
    opt,
    btn,
    tag,
    show,
    field,
    optField,
    notice,
    download,
    toast,
    canEdit,
    api,
    sites = [],
    initialTab = "bom",
    onBack,
    onChange,
  },
) {
  const doc = root.ownerDocument;
  const dialog = doc.querySelector("dialog");
  const closeDialog = () => dialog?.open && dialog.close();
  const optionalField =
    optField ||
    ((t, n, type = "text", v = "", extra = "") =>
      `<label class="tone-field">${t}<input class="tone-input" name="${n}" type="${type}" value="${esc(v)}" ${extra}></label>`);

  state.tab = initialTab;
  state.showCalcDetails = false;
  if (!state.plans.length) state.plans = [{ project: "", key: "", qty: "" }];

  let rows = [];
  let catalog = buildProductBomCatalog([]);
  let loading = true;
  let loadError = "";
  let reqSeq = 0;
  const selectedIds = new Set();

  const token = String(Date.now() + "-" + Math.random());
  root.dataset.prodBomToken = token;
  const isAlive = () =>
    root.isConnected && root.dataset.prodBomToken === token;

  function notify() {
    if (typeof onChange === "function") onChange(rows);
  }

  async function reload(showToast = false) {
    const seq = ++reqSeq;
    loading = true;
    loadError = "";
    draw();
    try {
      const res = await api.list();
      if (!isAlive() || seq !== reqSeq) return;
      rows = Array.isArray(res?.rows) ? res.rows : [];
      catalog = buildProductBomCatalog(rows);
      const validIds = new Set(rows.map((r) => r.id));
      for (const id of [...selectedIds]) {
        if (!validIds.has(id)) selectedIds.delete(id);
      }
      notify();
      if (showToast && toast) toast(`已同步 ${rows.length} 条 BOM 记录`);
    } catch (e) {
      if (!isAlive() || seq !== reqSeq) return;
      loadError = e.message || "加载 BOM 数据库失败";
    } finally {
      if (!isAlive() || seq !== reqSeq) return;
      loading = false;
      draw();
    }
  }

  function applyLocal(mode, rowOrId) {
    if (mode === "create") rows = [...rows, rowOrId];
    else if (mode === "update")
      rows = rows.map((r) => (r.id === rowOrId.id ? rowOrId : r));
    else if (mode === "delete") {
      rows = rows.filter((r) => r.id !== rowOrId);
      selectedIds.delete(rowOrId);
    } else if (mode === "batchDelete") {
      const removeSet = new Set(rowOrId);
      rows = rows.filter((r) => !removeSet.has(r.id));
      for (const id of removeSet) selectedIds.delete(id);
    }
    catalog = buildProductBomCatalog(rows);
    notify();
    draw();
  }

  function getFiltered() {
    const q = state.search.trim().toLowerCase();
    return rows.filter((r) => {
      if (state.project && r.project !== state.project) return false;
      if (state.mode === "box" && !(r.denominator > 1)) return false;
      if (state.mode === "piece" && r.denominator > 1) return false;
      if (!q) return true;
      return [
        r.project,
        r.product_name,
        r.sku,
        r.customer_code,
        r.site,
        r.component_sku,
        r.component_name,
        r.spec,
        r.note,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }

  function openEditor(mode, source = {}) {
    const isEdit = mode === "edit";
    const title = isEdit
      ? "编辑 BOM 明细"
      : mode === "clone"
        ? "复制新增 BOM 明细"
        : "新增 BOM 明细";
    const v = {
      seq: source.seq || "",
      project: source.project || state.project || "",
      customer_code: source.customer_code || "",
      sku: source.sku || "",
      product_name: source.product_name || "",
      site: source.site || "",
      component_sku: mode === "clone" ? "" : source.component_sku || "",
      component_name: mode === "clone" ? "" : source.component_name || "",
      spec: mode === "clone" ? "" : source.spec || "",
      material_attr: source.material_attr || "外购",
      unit: source.unit || "Pcs",
      numerator:
        mode === "clone"
          ? ""
          : source.numerator > 0
            ? String(source.numerator)
            : "",
      denominator:
        source.denominator > 0 ? String(source.denominator) : "1",
      note: source.note || "",
    };
    const siteOptions = [...new Set([...sites, v.site].filter(Boolean))];
    const html =
      notice(
        "统一 BOM 规则：<strong>分母用量 &gt; 1</strong> 视为按整箱计算（分母 = 整箱数，分子 = 该箱材料用量，按 ⌈数量 ÷ 分母⌉ × 分子 计料）；<strong>分母用量 = 1</strong> 视为按件直耗。",
      ) +
      '<div class="pair">' +
      field(
        "项目",
        "project",
        "text",
        v.project,
        'list="pbomProjectsList" placeholder="例如：C10 / CDX706"',
      ) +
      optionalField("客户编码（可选）", "customer_code", "text", v.customer_code) +
      "</div>" +
      '<datalist id="pbomProjectsList">' +
      catalog.projects
        .map((p) => `<option value="${esc(p)}"></option>`)
        .join("") +
      "</datalist>" +
      '<div class="pair">' +
      field("产品编码", "sku", "text", v.sku, 'placeholder="例如：AA02-01FL101-02"') +
      field("产品名称", "product_name", "text", v.product_name) +
      "</div>" +
      '<div class="pair">' +
      optionalField("序（可选）", "seq", "number", v.seq, 'min="0" step="1"') +
      optionalField(
        "默认仓库（可选）",
        "site",
        "text",
        v.site,
        'list="pbomSitesList" placeholder="例如：一厂 · 主仓"',
      ) +
      "</div>" +
      '<datalist id="pbomSitesList">' +
      siteOptions.map((p) => `<option value="${esc(p)}"></option>`).join("") +
      "</datalist>" +
      '<div class="pair">' +
      optionalField(
        "子项物料编码（可选）",
        "component_sku",
        "text",
        v.component_sku,
        'placeholder="留空则仅建产品档案"',
      ) +
      optionalField("物料名称（可选）", "component_name", "text", v.component_name) +
      "</div>" +
      optionalField("规格型号（可选）", "spec", "text", v.spec, 'maxlength="300"') +
      '<div class="pair">' +
      optionalField("物料属性", "material_attr", "text", v.material_attr, 'placeholder="外购 / 自制"') +
      optionalField("单位", "unit", "text", v.unit, 'placeholder="Pcs / M / KG"') +
      "</div>" +
      '<div class="pair">' +
      optionalField(
        "分子用量（每箱/每件用量）",
        "numerator",
        "number",
        v.numerator,
        'min="0" step="any" placeholder="0"',
      ) +
      field(
        "分母用量（整箱数，直耗填 1）",
        "denominator",
        "number",
        v.denominator,
        'min="0.0001" step="any"',
      ) +
      "</div>" +
      optionalField("备注（可选）", "note", "text", v.note, 'maxlength="200"');

    show(
      title,
      html,
      async (data) => {
        const normalized = normalizeProductBomRow({
          ...data,
          seq: Number.isNaN(data.seq) ? 0 : data.seq,
          numerator: Number.isNaN(data.numerator) ? 0 : data.numerator,
          denominator: Number.isNaN(data.denominator) ? 1 : data.denominator,
        });
        if (isEdit) {
          const res = await api.update(source.id, normalized);
          applyLocal("update", res.row);
          if (toast) toast("已更新 BOM 明细");
        } else {
          const res = await api.create(normalized);
          applyLocal("create", res.row);
          if (toast) toast("已新增 BOM 明细");
        }
        closeDialog();
      },
      isEdit ? "保存修改" : "确认新增",
    );
  }

  function confirmDelete(row) {
    show(
      "删除 BOM 明细",
      notice(
        `确定删除「${esc(row.project)} · ${esc(row.product_name)}（${esc(row.sku)}）」` +
          (row.component_sku
            ? `的子项「${esc(row.component_sku)} ${esc(row.component_name)}」`
            : "的产品建档行") +
          "吗？",
      ),
      async () => {
        await api.remove(row.id);
        applyLocal("delete", row.id);
        if (toast) toast("已删除 BOM 记录");
        closeDialog();
      },
      "确认删除",
    );
  }

  function confirmBatchDelete() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    show(
      "批量删除 BOM 明细",
      notice(`确定删除已勾选的 ${ids.length} 条记录吗？此操作不可撤销。`),
      async () => {
        await api.batchDelete(ids);
        applyLocal("batchDelete", ids);
        if (toast) toast(`已删除 ${ids.length} 条记录`);
        closeDialog();
      },
      "确认批量删除",
    );
  }

  function csvCell(v) {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }

  function exportCsv(filename, headers, dataRows) {
    const lines = [headers, ...dataRows]
      .map((r) => r.map(csvCell).join(","))
      .join("\r\n");
    if (download) download(filename, "\uFEFF" + lines, "text/csv;charset=utf-8");
  }

  function renderCalcTab() {
    const activePlans = state.plans.filter((p) => p.key && Number(p.qty) > 0);
    let calcResult = { totals: [], details: [] };
    let calcErr = "";
    if (activePlans.length) {
      try {
        calcResult = calculateUnifiedBom(
          catalog,
          activePlans.map((p) => ({ key: p.key, qty: Math.floor(Number(p.qty)) })),
        );
      } catch (e) {
        calcErr = e.message;
      }
    }
    const planRowsHtml = state.plans
      .map((p, idx) => {
        const proj = p.project || "";
        const prodList = proj ? catalog.byProject.get(proj) || [] : [];
        return (
          "<tr>" +
          `<td><select class="tone-input" data-calc-proj="${idx}">${opt("", "选择项目", proj)}${catalog.projects.map((pr) => opt(pr, pr, proj)).join("")}</select></td>` +
          `<td><select class="tone-input" data-calc-prod="${idx}">${opt("", proj ? "选择产品" : "请先选项目", p.key)}${prodList
            .map((pr) =>
              opt(
                pr.key,
                pr.product_name +
                  " · " +
                  pr.sku +
                  (pr.customer_code ? `（${pr.customer_code}）` : ""),
                p.key,
              ),
            )
            .join("")}</select></td>` +
          `<td><input class="tone-input" type="number" min="0" step="1" data-calc-qty="${idx}" placeholder="计划数量" value="${esc(p.qty)}"></td>` +
          `<td>${state.plans.length > 1 ? btn("移除", "pbomPlanDel:" + idx, "flat") : ""}</td>` +
          "</tr>"
        );
      })
      .join("");

    return (
      '<section class="tone-card box stack">' +
      '<div class="between wrap"><h2>BOM 用料计算</h2>' +
      '<div class="row wrap">' +
      btn("＋ 添加计划行", "pbomPlanAdd", "") +
      (calcResult.totals.length
        ? btn("导出汇总 CSV", "pbomExportTotals", "")
        : "") +
      "</div></div>" +
      notice(
        "按统一 BOM 自动计算：<strong>分母 &gt; 1</strong> 按整箱向上取整（⌈数量 ÷ 分母⌉ × 分子），<strong>分母 = 1</strong> 按件折算；同产品多行相同子件（如多段电线）自动合并汇总。",
      ) +
      '<div class="scroll"><table><thead><tr><th>项目</th><th>产品（名称 · 编码）</th><th>计划数量</th><th></th></tr></thead><tbody>' +
      planRowsHtml +
      "</tbody></table></div>" +
      (calcErr ? notice(esc(calcErr)) : "") +
      "</section>" +
      (calcResult.totals.length
        ? `<section class="tone-card box stack"><div class="between wrap"><h2>汇总需求 · ${calcResult.totals.length} 项物料</h2>` +
          `<button type="button" data-a="pbomToggleDetails" aria-expanded="${state.showCalcDetails}" aria-controls="pbomCalcDetails" class="tone-btn" data-variant="secondary">${
            state.showCalcDetails
              ? `收起计算明细 (${calcResult.details.length} 行)`
              : `计算明细 (${calcResult.details.length} 行)`
          }</button>` +
          "</div>" +
          '<div class="scroll"><table><thead><tr><th>子项物料编码</th><th>物料名称</th><th>规格型号</th><th>单位</th><th>总需求量</th><th>涉及项目</th><th>明细行数</th></tr></thead><tbody>' +
          calcResult.totals
            .map(
              (t) =>
                `<tr><td>${esc(t.code)}</td><td>${esc(t.name)}</td><td>${esc(t.spec || "—")}</td><td>${esc(t.unit || "—")}</td><td><strong>${esc(fmtNum(t.need))}</strong></td><td>${esc(t.projects.join("、"))}</td><td>${t.lines}</td></tr>`,
            )
            .join("") +
          "</tbody></table></div></section>" +
          (state.showCalcDetails
            ? `<section id="pbomCalcDetails" class="tone-card box stack"><div class="between wrap"><h2>计算明细 · ${calcResult.details.length} 行</h2>` +
              `<div class="row wrap">${btn("导出明细 CSV", "pbomExportDetails", "")}${btn("收起", "pbomToggleDetails", "flat")}</div></div>` +
              '<div class="scroll"><table><thead><tr><th>项目</th><th>产品</th><th>计划量</th><th>子项编码</th><th>物料名称</th><th>分子 / 分母</th><th>计料方式</th><th>公式</th><th>需求量</th></tr></thead><tbody>' +
              calcResult.details
                .map(
                  (d) =>
                    `<tr><td>${esc(d.project)}</td><td>${esc(d.product_name)} <small>${esc(d.sku)}</small></td><td>${fmtNum(d.planQty)}</td><td>${esc(d.component_sku)}</td><td>${esc(d.component_name)}</td><td>${fmtNum(d.numerator)} / ${fmtNum(d.denominator)}</td><td>${tag(d.ruleLabel, d.rule === "per_box" ? "green" : "blue")}</td><td><small>${esc(d.formula)}</small></td><td><strong>${esc(fmtNum(d.need))}</strong>${d.unit ? " " + esc(d.unit) : ""}</td></tr>`,
                )
                .join("") +
              "</tbody></table></div></section>"
            : "")
        : "")
    );
  }

  function renderBomTab(slice, filtered, totalPages) {
    const allOnPageSelected =
      slice.length > 0 && slice.every((r) => selectedIds.has(r.id));
    return (
      '<section class="tone-card box stack">' +
      '<div class="between wrap">' +
      '<div class="row wrap">' +
      `<input class="tone-input" id="pbomSearch" type="search" placeholder="搜索项目 / 产品 / 编码 / 子件 / 规格" value="${esc(state.search)}">` +
      `<select class="tone-input" id="pbomProject" aria-label="筛选项目">${opt("", "全部项目", state.project)}${catalog.projects.map((p) => opt(p, p, state.project)).join("")}</select>` +
      `<select class="tone-input" id="pbomMode" aria-label="计料方式">${opt("", "全部计料方式", state.mode)}${opt("box", "按整箱（分母>1）", state.mode)}${opt("piece", "按件折算（分母=1）", state.mode)}</select>` +
      "</div>" +
      '<div class="row wrap">' +
      (canEdit && selectedIds.size
        ? btn(`批量删除 (${selectedIds.size})`, "pbomBatchDel", "")
        : "") +
      (canEdit ? btn("＋ 新增 BOM", "pbomAdd", "primary") : "") +
      "</div></div>" +
      (slice.length
        ? '<div class="scroll"><table><thead><tr>' +
          (canEdit
            ? `<th><input type="checkbox" id="pbomCheckAll" aria-label="全选当前页" ${allOnPageSelected ? "checked" : ""}></th>`
            : "") +
          "<th>序</th><th>项目</th><th>客户编码</th><th>产品编码</th><th>产品名称</th><th>子项物料编码</th><th>物料名称</th><th>规格型号</th><th>单位</th><th>分子</th><th>分母</th><th>计料方式</th>" +
          (canEdit ? "<th>操作</th>" : "") +
          "</tr></thead><tbody>" +
          slice
            .map((r) => {
              const rule = inferBomRule(r);
              return (
                "<tr>" +
                (canEdit
                  ? `<td><input type="checkbox" data-pbom-sel="${r.id}" ${selectedIds.has(r.id) ? "checked" : ""}></td>`
                  : "") +
                `<td>${r.seq || "—"}</td>` +
                `<td>${esc(r.project)}</td>` +
                `<td>${esc(r.customer_code || "—")}</td>` +
                `<td>${esc(r.sku)}</td>` +
                `<td>${esc(r.product_name)}</td>` +
                `<td>${r.component_sku ? esc(r.component_sku) : tag("待补子件", "orange")}</td>` +
                `<td>${esc(r.component_name || "—")}</td>` +
                `<td><small>${esc(r.spec || "—")}</small></td>` +
                `<td>${esc(r.unit || "—")}</td>` +
                `<td>${fmtNum(r.numerator)}</td>` +
                `<td>${fmtNum(r.denominator)}</td>` +
                `<td>${tag(rule.label, rule.mode === "per_box" ? "green" : rule.mode === "zero" ? "purple" : "blue")}</td>` +
                (canEdit
                  ? `<td class="row nowrap">${btn("编辑", "pbomEdit:" + r.id, "flat")}${btn("复制", "pbomClone:" + r.id, "flat")}${btn("删除", "pbomDel:" + r.id, "flat")}</td>`
                  : "") +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>"
        : notice(
            rows.length
              ? "当前筛选条件下暂无记录。"
              : canEdit
                ? "BOM 数据库为空，点击右上角「＋ 新增 BOM」添加。"
                : "BOM 数据库为空，请联系技术岗或管理员维护。",
          )) +
      `<div class="between"><span class="muted">共 ${filtered.length} 条记录（第 ${state.page} / ${totalPages} 页）</span>` +
      (totalPages > 1
        ? '<div class="row">' +
          (state.page > 1 ? btn("上一页", "pbomPrev", "") : "") +
          (state.page < totalPages ? btn("下一页", "pbomNext", "") : "") +
          "</div>"
        : "") +
      "</div></section>"
    );
  }

  function draw() {
    if (!isAlive()) return;
    const filtered = getFiltered();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);
    const boxCount = rows.filter((r) => r.denominator > 1).length;
    const compCount = new Set(
      rows.filter((r) => r.component_sku).map((r) => r.component_sku.toUpperCase()),
    ).size;

    let bodyHtml = "";
    if (loading) {
      bodyHtml = `<section class="tone-card box">${notice("正在从数据库加载统一 BOM 表…")}</section>`;
    } else if (loadError) {
      bodyHtml =
        `<section class="tone-card box stack">${notice(esc(loadError))}` +
        `<div class="row">${btn("重试", "pbomReload", "")}${onBack ? btn("返回", "pbomBack", "") : ""}</div></section>`;
    } else {
      bodyHtml =
        '<div class="between wrap" style="margin-bottom:12px">' +
        '<div class="row wrap">' +
        `<button type="button" role="tab" aria-selected="${state.tab === "bom"}" data-a="pbomTab:bom" class="tone-btn ${state.tab === "bom" ? "selected" : ""}" data-variant="ghost">BOM 明细</button>` +
        `<button type="button" role="tab" aria-selected="${state.tab === "calc"}" data-a="pbomTab:calc" class="tone-btn ${state.tab === "calc" ? "selected" : ""}" data-variant="ghost">用料计算</button>` +
        tag(`项目 ${catalog.projects.length}`, "blue") +
        tag(`产品 ${catalog.products.length}`, "green") +
        tag(`物料 ${compCount}`, "purple") +
        tag(`按箱 ${boxCount}`, "orange") +
        "</div>" +
        '<div class="row wrap">' +
        (onBack ? btn("返回生产计划", "pbomBack", "") : "") +
        btn("刷新", "pbomReload", "") +
        "</div></div>" +
        (state.tab === "calc"
          ? renderCalcTab()
          : renderBomTab(slice, filtered, totalPages));
    }

    root.innerHTML = bodyHtml;

    const searchInput = root.querySelector("#pbomSearch");
    if (searchInput) {
      searchInput.oninput = () => {
        state.search = searchInput.value;
        state.page = 1;
        draw();
        const next = root.querySelector("#pbomSearch");
        if (next) {
          next.focus();
          next.setSelectionRange(next.value.length, next.value.length);
        }
      };
    }
    const projectSel = root.querySelector("#pbomProject");
    if (projectSel) {
      projectSel.onchange = () => {
        state.project = projectSel.value;
        state.page = 1;
        draw();
      };
    }
    const modeSel = root.querySelector("#pbomMode");
    if (modeSel) {
      modeSel.onchange = () => {
        state.mode = modeSel.value;
        state.page = 1;
        draw();
      };
    }
    const checkAll = root.querySelector("#pbomCheckAll");
    if (checkAll) {
      checkAll.onchange = () => {
        for (const r of slice) {
          if (checkAll.checked) selectedIds.add(r.id);
          else selectedIds.delete(r.id);
        }
        draw();
      };
    }
    root.querySelectorAll("[data-pbom-sel]").forEach((cb) => {
      cb.onchange = () => {
        const id = Number(cb.dataset.pbomSel);
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        draw();
      };
    });
    root.querySelectorAll("[data-calc-proj]").forEach((sel) => {
      sel.onchange = () => {
        const idx = Number(sel.dataset.calcProj);
        state.plans[idx].project = sel.value;
        state.plans[idx].key = "";
        draw();
      };
    });
    root.querySelectorAll("[data-calc-prod]").forEach((sel) => {
      sel.onchange = () => {
        const idx = Number(sel.dataset.calcProd);
        state.plans[idx].key = sel.value;
        draw();
      };
    });
    root.querySelectorAll("[data-calc-qty]").forEach((inp) => {
      inp.onchange = () => {
        const idx = Number(inp.dataset.calcQty);
        state.plans[idx].qty = inp.value;
        draw();
      };
    });
    root.querySelectorAll("[data-a]").forEach((el) => {
      el.onclick = () => {
        const a = el.dataset.a;
        if (a === "pbomReload") reload(true);
        else if (a === "pbomBack" && onBack) onBack();
        else if (a === "pbomAdd") openEditor("create");
        else if (a === "pbomBatchDel") confirmBatchDelete();
        else if (a.startsWith("pbomTab:")) {
          state.tab = a.slice(8);
          draw();
        } else if (a === "pbomPlanAdd") {
          state.plans.push({ project: "", key: "", qty: "" });
          draw();
        } else if (a.startsWith("pbomPlanDel:")) {
          state.plans.splice(Number(a.slice(12)), 1);
          draw();
        } else if (a === "pbomToggleDetails") {
          state.showCalcDetails = !state.showCalcDetails;
          draw();
          if (state.showCalcDetails) {
            root
              .querySelector("#pbomCalcDetails")
              ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
          }
        } else if (a === "pbomExportTotals" || a === "pbomExportDetails") {
          const activePlans = state.plans
            .filter((p) => p.key && Number(p.qty) > 0)
            .map((p) => ({ key: p.key, qty: Math.floor(Number(p.qty)) }));
          const res = calculateUnifiedBom(catalog, activePlans);
          if (a === "pbomExportTotals") {
            exportCsv(
              "BOM用料汇总.csv",
              ["子项物料编码", "物料名称", "规格型号", "单位", "总需求量", "涉及项目", "明细行数"],
              res.totals.map((t) => [
                t.code,
                t.name,
                t.spec,
                t.unit,
                t.need,
                t.projects.join(" / "),
                t.lines,
              ]),
            );
          } else {
            exportCsv(
              "BOM用料明细.csv",
              ["项目", "客户编码", "产品编码", "产品名称", "计划量", "序", "子项编码", "物料名称", "规格型号", "单位", "分子", "分母", "计料方式", "公式", "需求量"],
              res.details.map((d) => [
                d.project,
                d.customer_code,
                d.sku,
                d.product_name,
                d.planQty,
                d.seq,
                d.component_sku,
                d.component_name,
                d.spec,
                d.unit,
                d.numerator,
                d.denominator,
                d.ruleLabel,
                d.formula,
                d.need,
              ]),
            );
          }
        } else if (a === "pbomPrev") {
          state.page = Math.max(1, state.page - 1);
          draw();
        } else if (a === "pbomNext") {
          state.page = Math.min(totalPages, state.page + 1);
          draw();
        } else if (a.startsWith("pbomEdit:")) {
          const row = rows.find((r) => r.id === Number(a.slice(9)));
          if (row) openEditor("edit", row);
        } else if (a.startsWith("pbomClone:")) {
          const row = rows.find((r) => r.id === Number(a.slice(10)));
          if (row) openEditor("clone", row);
        } else if (a.startsWith("pbomDel:")) {
          const row = rows.find((r) => r.id === Number(a.slice(8)));
          if (row) confirmDelete(row);
        }
      };
    });
  }

  reload(false);
}
