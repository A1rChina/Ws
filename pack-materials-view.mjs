export function mountPackMaterials(
  root,
  { rows, canEdit, esc, tag, field, optField, show, sync },
) {
  const action = (id, label, primary = false) =>
    `<button type="button" class="tone-btn" data-variant="${primary ? "primary" : "secondary"}" data-material="${id}">${label}</button>`;
  const enabled = rows.filter((r) => r.active).length;
  root.innerHTML = `<section class="tone-card box stack">
    <div class="between wrap"><div class="row wrap"><b>共 ${rows.length} 种</b>
    ${tag("启用 " + enabled, "green")}<span>停用 ${rows.length - enabled} · 未设仓库 ${rows.filter((r) => !r.site).length}</span></div>
    ${canEdit ? action("add", "新增包材", true) : ""}</div>
    <div class="row wrap">
    <input type="search" class="tone-input" style="flex:1;min-width:180px" placeholder="搜索编码、名称、规格或仓库" aria-label="搜索包材">
    <select class="tone-input" style="width:auto" aria-label="筛选包材">
      <option value="all">全部包材</option><option value="on">启用</option><option value="off">停用</option><option value="empty">未设仓库</option>
    </select><span data-count aria-live="polite"></span></div>
    ${canEdit ? `<div class="row wrap" data-batch><span></span>${action("site", "批量设置仓库")}${action("enable", "启用")}${action("disable", "停用")}</div>` : ""}
    <div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr>
    ${canEdit ? '<th><input type="checkbox" aria-label="全选筛选结果"></th>' : ""}
    <th>物料编码</th><th>名称</th><th>规格型号</th><th>默认仓库</th><th>状态</th>${canEdit ? "<th>操作</th>" : ""}
    </tr></thead><tbody></tbody></table></div></section>`;
  const get = (selector) => root.querySelector(selector);
  const search = get("input[type=search]");
  const filter = get("select");
  const all = get("thead input");
  const selected = new Set();
  let visible = [];
  function refreshSelection() {
    if (!canEdit) return;
    all.checked = selected.size > 0 && selected.size === visible.length;
    all.indeterminate = selected.size > 0 && !all.checked;
    get("[data-batch] span").textContent = "已选 " + selected.size + " 种";
    for (const b of root.querySelectorAll("[data-batch] button"))
      b.disabled = !selected.size;
  }
  function draw() {
    selected.clear();
    const term = search.value.trim().toLowerCase();
    visible = rows.filter(
      (r) =>
        ({ all: true, on: r.active, off: !r.active, empty: !r.site })[
          filter.value
        ] &&
        [r.code, r.name, r.spec, r.site].join(" ").toLowerCase().includes(term),
    );
    get("[data-count]").textContent = "显示 " + visible.length + " 种";
    get("tbody").innerHTML =
      visible
        .map(
          (r, i) => `<tr>
      ${canEdit ? `<td><input type="checkbox" value="${i}" aria-label="选择 ${esc(r.code)}"></td>` : ""}
      <td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.spec || "—")}</td>
      <td>${esc(r.site || "—")}</td><td>${r.active ? tag("启用", "green") : tag("停用", "orange")}</td>
      ${canEdit ? `<td>${action(i, "编辑")}</td>` : ""}</tr>`,
        )
        .join("") ||
      `<tr><td colspan="${canEdit ? 7 : 5}" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">${rows.length ? "未找到匹配的包材" : "暂无包材"}</div></td></tr>`;
    refreshSelection();
  }
  filter.onchange = search.oninput = draw;
  draw();
  if (!canEdit) return;
  all.onchange = () => {
    selected.clear();
    for (const box of root.querySelectorAll("tbody input")) {
      box.checked = all.checked;
      if (box.checked) selected.add(visible[box.value].code);
    }
    refreshSelection();
  };
  get("tbody").onchange = ({ target }) => {
    const code = visible[target.value].code;
    if (target.checked) selected.add(code);
    else selected.delete(code);
    refreshSelection();
  };
  root.onclick = (e) => {
    const id = e.target.closest("[data-material]")?.dataset.material;
    if (!id) return;
    const codes = [...selected];
    const save = (payload) => sync({ type: "packMaterial", ...payload });
    if (id === "site")
      return show(
        "设置 " + codes.length + " 种包材的默认仓库",
        field("默认仓库", "site", "text", "", "maxlength=80"),
        (data) => save({ op: "site", codes, site: data.site }),
      );
    if (id === "enable" || id === "disable") {
      const active = id === "enable";
      return show(
        (active ? "启用" : "停用") + codes.length + " 种包材",
        "<p>保存后将影响后续包装配料和发料，已下发的拣料任务保持不变。</p><p>" +
          esc(codes.slice(0, 5).join("、")) +
          (codes.length > 5 ? "…" : "") +
          "</p>",
        () => save({ op: "status", codes, active }),
        "确认",
      );
    }
    const r = visible[id];
    show(
      r ? "编辑包材" : "新增包材",
      field(
        "物料编码",
        "code",
        "text",
        r?.code,
        r ? "readonly" : "maxlength=80",
      ) +
        field("名称", "name", "text", r?.name, "maxlength=80") +
        optField("规格型号", "spec", "text", r?.spec, "maxlength=500") +
        optField(
          "默认仓库",
          "site",
          "text",
          r?.site ?? "包材库",
          "maxlength=80",
        ),
      (data) => save({ ...data, op: r ? "edit" : "create" }),
    );
  };
}
