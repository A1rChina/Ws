import readXlsxFile from "read-excel-file";
import Papa from "papaparse";
import {
  packagingCatalog,
  calculatePackaging,
  workbookPlans,
  methods,
} from "./packaging.mjs";

export function mountPackaging(
  root,
  sheet,
  { esc, opt, btn, show, field, notice, detail, sync, download, canImport },
) {
  const catalog = sheet && packagingCatalog(sheet);
  const blank = () => ({ project: "", id: "", qty: null });
  let plans = [blank()],
    method = methods[0];
  const warnings = (c) =>
    c.warnings.length
      ? "<details><summary>重复记录 " +
        c.warnings.length +
        " 行 · 涉及的产品暂停计算</summary>" +
        c.warnings.map((w) => "<p>" + esc(w) + "</p>").join("") +
        "</details>"
      : "";
  const summary = (c) =>
    c.projects.length +
    " 个项目 · " +
    c.products.size +
    " 个产品方案 · " +
    c.count +
    " 种包材";
  function loadFile(master) {
    show(
      master ? "导入包装方案" : "从 Excel 读取计划",
      notice(
        master
          ? "读取 Sheet1 前十列，按单箱容量和使用数量重新计算。"
          : "读取「多产品合并发料」第 9 至 58 行，替换本页计划，使用系统当前包装方案。",
      ) + field("包装用量计算表", "file", "file", "", 'accept=".xlsx"'),
      async ({ file }) => {
        if (file.size > 5000000) throw Error("请选择 5 MB 以内的工作簿");
        const rows = await readXlsxFile(await file.arrayBuffer(), {
          sheet: master ? "Sheet1" : "多产品合并发料",
        });
        if (master) {
          const action = {
            type: "packaging",
            sheet: rows.map((r) => r.slice(0, 10)),
          };
          if (JSON.stringify(action).length > 1499900)
            throw Error("包装方案数据超出提交上限");
          const c = packagingCatalog(action.sheet);
          show(
            "核对包装方案",
            detail(
              ["现有方案", catalog ? summary(catalog) : "尚未导入"],
              ["导入后", summary(c)],
            ) +
              warnings(c) +
              notice(
                "确认后将整体替换当前空间的包装方案，未列出的方案将移除。库存及生产 BOM 保持不变。",
              ),
            () => sync(action),
            "确认导入",
          );
        } else {
          const next = workbookPlans(catalog, rows);
          plans = next;
          method = methods.includes(rows[3][0]) ? rows[3][0] : methods[0];
          root.ownerDocument.querySelector("dialog").close();
          draw();
        }
      },
      master ? "预览方案" : "读取计划",
    );
  }
  const table = (headers, rows) =>
    '<div class="scroll"><table><thead><tr>' +
    headers.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((v) => "<td>" + esc(v) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>";
  const select = (key, items, value, label) =>
    "<label>" +
    label +
    '<select class="tone-input" data-key="' +
    key +
    '">' +
    items.map(([v, t]) => opt(v, t, value)).join("") +
    "</select></label>";
  function line(p, i) {
    const choices = [...catalog.products.values()].filter(
      (x) => x.project === p.project,
    );
    return (
      '<div class="pack-line" data-index="' +
      i +
      '">' +
      select(
        "project",
        [["", "选择项目"], ...catalog.projects.map((v) => [v, v])],
        p.project,
        "项目 " + (i + 1),
      ) +
      select(
        "id",
        [
          ["", "选择产品"],
          ...choices.map((x) => [
            x.id,
            (x.errors.length ? "[重复] " : "") +
              x.name +
              " ｜ " +
              x.customer +
              " / " +
              x.sku,
          ]),
        ],
        p.id,
        "产品名称 · 客户编码 / 内部编码",
      ) +
      '<label>计划数量（件）<input class="tone-input" type="number" min="0" step="1" placeholder="请输入" value="' +
      esc(p.qty) +
      '"></label>' +
      btn("移除", "packRemove:" + i, "flat") +
      "</div>"
    );
  }
  function draw() {
    root.innerHTML =
      '<section class="tone-card box stack"><div class="between"><h2>包装方案</h2>' +
      (canImport
        ? btn(
            catalog ? "更新包装方案" : "导入包装方案",
            "packMaster",
            catalog ? "" : "primary",
          )
        : "") +
      "</div>" +
      (catalog
        ? "<p>" + summary(catalog) + "</p>" + warnings(catalog)
        : notice(
            "请由技术岗或管理员导入《包装用量计算》Excel 的 Sheet1，导入后即可按项目选择产品。",
          )) +
      "</section>";
    if (!catalog) return;
    root.insertAdjacentHTML(
      "beforeend",
      '<section class="tone-card box stack"><div class="between"><h2>配料计划</h2><div class="row">' +
        btn("读取 Excel 计划", "packRead") +
        btn("添加产品", "packAdd", "primary") +
        "</div></div>" +
        select(
          "method",
          methods.map((v) => [v, v]),
          method,
          "计算方式",
        ) +
        '<p class="muted" id="packRule"></p>' +
        plans.map(line).join("") +
        '</section><div id="packResult" aria-live="polite"></div>',
    );
    update();
  }
  function update() {
    root.querySelector("#packRule").textContent =
      (method === methods[0]
        ? "计划数量 ÷ 单箱容量，向上取整后乘每箱使用量"
        : "计划数量 × 每箱使用量 ÷ 单箱容量") +
      "。每项向上取整后按包装编码合并，不跨产品合箱。";
    const out = root.querySelector("#packResult");
    out.onclick = null;
    try {
      const { totals, details } = calculatePackaging(catalog, plans, method);
      const groups = [
        [
          "合并需求",
          ["包装编码", "包装名称", "类别", "规格", "需求数量", "所属项目"],
          totals.map((r) => [
            r.code,
            r.title,
            r.kind,
            r.spec,
            r.need,
            [...r.projects].join("、"),
          ]),
        ],
        [
          "计算明细",
          [
            "项目",
            "产品",
            "客户编码",
            "内部编码",
            "计划件数",
            "包装编码",
            "包装名称",
            "单箱容量",
            "每箱用量",
            "单件用量",
            "箱数",
            "理论需求",
            "需求数量",
            "原表行号",
          ],
          details.map((r) => [
            r.project,
            r.name,
            r.customer,
            r.sku,
            r.qty,
            r.code,
            r.title,
            r.capacity,
            r.usage,
            r.rate,
            r.boxes,
            r.theoretical,
            r.need,
            r.line,
          ]),
        ],
      ];
      out.innerHTML = groups
        .map(
          ([name, headers, rows], i) =>
            '<section class="tone-card box stack"><div class="between"><h2>' +
            name +
            " · " +
            rows.length +
            " 项</h2>" +
            (rows.length ? btn("导出 CSV", "packCsv:" + i) : "") +
            "</div>" +
            (rows.length
              ? table(headers, rows)
              : notice("没有大于零的包材需求")) +
            "</section>",
        )
        .join("");
      out.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (!a?.startsWith("packCsv:")) return;
        const [name, headers, rows] = groups[Number(a.split(":")[1])];
        download(
          method + "-" + name + ".csv",
          "\uFEFF" + Papa.unparse([headers, ...rows], { escapeFormulae: true }),
        );
      };
    } catch (e) {
      out.innerHTML = notice(esc(e.message));
    }
  }
  root.onclick = (e) => {
    const [action, index] =
      e.target.closest("[data-a]")?.dataset.a?.split(":") || [];
    if (action === "packMaster" && canImport) loadFile(true);
    if (action === "packRead") loadFile(false);
    if (action === "packAdd") {
      plans.push(blank());
      draw();
      root.querySelector(".pack-line:last-child select")?.focus();
    }
    if (action === "packRemove") {
      plans.splice(Number(index), 1);
      if (!plans.length) plans.push(blank());
      draw();
    }
  };
  root.oninput = ({ target }) => {
    if (target.tagName !== "INPUT") return;
    plans[target.closest(".pack-line").dataset.index].qty =
      target.value === "" ? null : target.valueAsNumber;
    update();
  };
  root.onchange = ({ target }) => {
    if (target.tagName !== "SELECT") return;
    if (target.dataset.key === "method") {
      method = target.value;
      update();
      return;
    }
    const row = target.closest(".pack-line"),
      i = Number(row.dataset.index);
    if (target.dataset.key === "project") {
      plans[i] = { ...blank(), project: target.value };
      row.outerHTML = line(plans[i], i);
    } else plans[i].id = target.value;
    update();
  };
  draw();
}
