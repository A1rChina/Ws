import {
  buildProductBomCatalog,
  normalizeProductBomRow,
} from "./product-bom.mjs";

const PAGE_SIZE = 50;
const fmtNum = (n) =>
  Number.isFinite(Number(n))
    ? new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(
        Number(n),
      )
    : "—";

let state = {
  search: "",
  project: "",
  page: 1,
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
    toast,
    canEdit,
    api,
    sites = [],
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
      if (showToast && toast) toast(`已同步 ${rows.length} 条产品 BOM 记录`);
    } catch (e) {
      if (!isAlive() || seq !== reqSeq) return;
      loadError = e.message || "加载产品 BOM 失败";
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
      if (!q) return true;
      return [
        r.project,
        r.product_name,
        r.sku,
        r.customer_code,
        r.site,
        r.component_sku,
        r.component_name,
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
      ? "编辑产品 BOM"
      : mode === "clone"
        ? "复制新增产品 BOM"
        : "新增产品 BOM";
    const v = {
      project: source.project || state.project || "",
      product_name: source.product_name || "",
      sku: source.sku || "",
      customer_code: source.customer_code || "",
      site: source.site || "",
      component_sku: mode === "clone" ? "" : source.component_sku || "",
      component_name: mode === "clone" ? "" : source.component_name || "",
      qty_per_unit:
        mode === "clone"
          ? ""
          : source.qty_per_unit > 0
            ? String(source.qty_per_unit)
            : "",
      unit: source.unit || "",
      note: source.note || "",
    };
    const siteOptions = [...new Set([...sites, v.site].filter(Boolean))];
    const html =
      notice(
        "生产计划新增时直接读取本表的「项目名称 → 产品」列表。子件编码与单件用量可留空，仅作为产品建档行。",
      ) +
      '<div class="pair">' +
      field(
        "项目名称",
        "project",
        "text",
        v.project,
        'list="pbomProjectsList" placeholder="例如：C10左舵 / X1 平台"',
      ) +
      field(
        "产品名称",
        "product_name",
        "text",
        v.product_name,
        'placeholder="例如：左仪表台氛围灯"',
      ) +
      "</div>" +
      '<datalist id="pbomProjectsList">' +
      catalog.projects
        .map((p) => `<option value="${esc(p)}"></option>`)
        .join("") +
      "</datalist>" +
      '<div class="pair">' +
      field(
        "产品内部编码",
        "sku",
        "text",
        v.sku,
        'placeholder="例如：AA02-01FL101-02"',
      ) +
      optionalField(
        "客户件号（可选）",
        "customer_code",
        "text",
        v.customer_code,
        'placeholder="例如：8041150-BA01"',
      ) +
      "</div>" +
      optionalField(
        "默认工厂 / 仓库（可选）",
        "site",
        "text",
        v.site,
        'list="pbomSitesList" placeholder="例如：一厂 · 主仓"',
      ) +
      '<datalist id="pbomSitesList">' +
      siteOptions.map((p) => `<option value="${esc(p)}"></option>`).join("") +
      "</datalist>" +
      '<div class="pair">' +
      optionalField(
        "子件编码（可选）",
        "component_sku",
        "text",
        v.component_sku,
        'placeholder="留空则仅建产品档案"',
      ) +
      optionalField(
        "子件名称（可选）",
        "component_name",
        "text",
        v.component_name,
        'placeholder="例如：发光模组"',
      ) +
      "</div>" +
      '<div class="pair">' +
      optionalField(
        "单件用量（填子件时必填）",
        "qty_per_unit",
        "number",
        v.qty_per_unit,
        'min="0" step="any" placeholder="0"',
      ) +
      optionalField("单位（可选）", "unit", "text", v.unit, 'placeholder="件 / 个 / 套"') +
      "</div>" +
      optionalField("备注（可选）", "note", "text", v.note, 'maxlength="200"');

    show(
      title,
      html,
      async (data) => {
        const normalized = normalizeProductBomRow({
          ...data,
          qty_per_unit: Number.isNaN(data.qty_per_unit) ? 0 : data.qty_per_unit,
        });
        if (isEdit) {
          const res = await api.update(source.id, normalized);
          applyLocal("update", res.row);
          if (toast) toast("已更新产品 BOM");
        } else {
          const res = await api.create(normalized);
          applyLocal("create", res.row);
          if (toast) toast("已新增产品 BOM");
        }
        closeDialog();
      },
      isEdit ? "保存修改" : "确认新增",
    );
  }

  function confirmDelete(row) {
    show(
      "删除产品 BOM",
      notice(
        `确定删除「${esc(row.project)} · ${esc(row.product_name)}（${esc(row.sku)}）」` +
          (row.component_sku
            ? `的子件「${esc(row.component_sku)}」`
            : "的产品建档行") +
          "吗？",
      ),
      async () => {
        await api.remove(row.id);
        applyLocal("delete", row.id);
        if (toast) toast("已删除产品 BOM 记录");
        closeDialog();
      },
      "确认删除",
    );
  }

  function confirmBatchDelete() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    show(
      "批量删除产品 BOM",
      notice(`确定删除已勾选的 ${ids.length} 条产品 BOM 记录吗？此操作不可撤销。`),
      async () => {
        await api.batchDelete(ids);
        applyLocal("batchDelete", ids);
        if (toast) toast(`已删除 ${ids.length} 条记录`);
        closeDialog();
      },
      "确认批量删除",
    );
  }

  function draw() {
    if (!isAlive()) return;
    const filtered = getFiltered();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);
    const compCount = new Set(
      rows.filter((r) => r.component_sku).map((r) => r.component_sku.toUpperCase()),
    ).size;

    let bodyHtml = "";
    if (loading) {
      bodyHtml = `<section class="tone-card box">${notice("正在从数据库加载产品 BOM 表…")}</section>`;
    } else if (loadError) {
      bodyHtml =
        `<section class="tone-card box stack">${notice(esc(loadError))}` +
        `<div class="row">${btn("重试", "pbomReload", "")}${onBack ? btn("返回生产计划", "pbomBack", "") : ""}</div></section>`;
    } else {
      const allOnPageSelected =
        slice.length > 0 && slice.every((r) => selectedIds.has(r.id));
      bodyHtml =
        '<section class="tone-card box stack">' +
        '<div class="between wrap">' +
        '<div class="row wrap">' +
        `<h2>产品 BOM 数据库</h2>` +
        tag(`项目 ${catalog.projects.length}`, "blue") +
        tag(`产品 ${catalog.products.length}`, "green") +
        tag(`子件 ${compCount}`, "purple") +
        `</div>` +
        '<div class="row wrap">' +
        (onBack ? btn("返回生产计划", "pbomBack", "") : "") +
        btn("刷新", "pbomReload", "") +
        (canEdit && selectedIds.size
          ? btn(`批量删除 (${selectedIds.size})`, "pbomBatchDel", "")
          : "") +
        (canEdit ? btn("＋ 新增产品 BOM", "pbomAdd", "primary") : "") +
        "</div></div>" +
        '<div class="row wrap">' +
        `<input class="tone-input" id="pbomSearch" type="search" placeholder="搜索项目 / 产品 / 内部编码 / 客户件号 / 子件" value="${esc(state.search)}">` +
        `<select class="tone-input" id="pbomProject" aria-label="筛选项目">${opt("", "全部项目", state.project)}${catalog.projects.map((p) => opt(p, p, state.project)).join("")}</select>` +
        "</div>" +
        (slice.length
          ? '<div class="scroll"><table><thead><tr>' +
            (canEdit
              ? `<th><input type="checkbox" id="pbomCheckAll" aria-label="全选当前页" ${allOnPageSelected ? "checked" : ""}></th>`
              : "") +
            "<th>项目名称</th><th>产品名称</th><th>内部编码</th><th>客户件号</th><th>默认仓库</th><th>子件编码</th><th>子件名称</th><th>单件用量</th><th>备注</th>" +
            (canEdit ? "<th>操作</th>" : "") +
            "</tr></thead><tbody>" +
            slice
              .map(
                (r) =>
                  "<tr>" +
                  (canEdit
                    ? `<td><input type="checkbox" data-pbom-sel="${r.id}" ${selectedIds.has(r.id) ? "checked" : ""}></td>`
                    : "") +
                  `<td>${esc(r.project)}</td>` +
                  `<td>${esc(r.product_name)}</td>` +
                  `<td>${esc(r.sku)}</td>` +
                  `<td>${esc(r.customer_code || "—")}</td>` +
                  `<td>${esc(r.site || "—")}</td>` +
                  `<td>${r.component_sku ? esc(r.component_sku) : tag("待补子件", "orange")}</td>` +
                  `<td>${esc(r.component_name || "—")}</td>` +
                  `<td>${r.component_sku ? esc(fmtNum(r.qty_per_unit) + (r.unit ? " " + r.unit : "")) : "—"}</td>` +
                  `<td>${esc(r.note || "—")}</td>` +
                  (canEdit
                    ? `<td class="row nowrap">${btn("编辑", "pbomEdit:" + r.id, "flat")}${btn("复制", "pbomClone:" + r.id, "flat")}${btn("删除", "pbomDel:" + r.id, "flat")}</td>`
                    : "") +
                  "</tr>",
              )
              .join("") +
            "</tbody></table></div>"
          : notice(
              rows.length
                ? "当前筛选条件下暂无记录。"
                : canEdit
                  ? "产品 BOM 数据库为空，点击右上角「＋ 新增产品 BOM」添加项目与产品。"
                  : "产品 BOM 数据库为空，请联系技术岗或管理员维护。",
            )) +
        `<div class="between"><span class="muted">共 ${filtered.length} 条记录（第 ${state.page} / ${totalPages} 页）</span>` +
        (totalPages > 1
          ? '<div class="row">' +
            (state.page > 1 ? btn("上一页", "pbomPrev", "") : "") +
            (state.page < totalPages ? btn("下一页", "pbomNext", "") : "") +
            "</div>"
          : "") +
        "</div></section>";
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
    root.querySelectorAll("[data-a]").forEach((el) => {
      el.onclick = () => {
        const a = el.dataset.a;
        if (a === "pbomReload") reload(true);
        else if (a === "pbomBack" && onBack) onBack();
        else if (a === "pbomAdd") openEditor("create");
        else if (a === "pbomBatchDel") confirmBatchDelete();
        else if (a === "pbomPrev") {
          state.page = Math.max(1, state.page - 1);
          draw();
        } else if (a === "pbomNext") {
          state.page = Math.min(totalPages, state.page + 1);
          draw();
        } else if (a.startsWith("pbomEdit:")) {
          const id = Number(a.slice(9));
          const row = rows.find((r) => r.id === id);
          if (row) openEditor("edit", row);
        } else if (a.startsWith("pbomClone:")) {
          const id = Number(a.slice(10));
          const row = rows.find((r) => r.id === id);
          if (row) openEditor("clone", row);
        } else if (a.startsWith("pbomDel:")) {
          const id = Number(a.slice(8));
          const row = rows.find((r) => r.id === id);
          if (row) confirmDelete(row);
        }
      };
    });
  }

  // Note: closeDialog kept available for future modal extensions.
  void closeDialog;
  reload(false);
}
