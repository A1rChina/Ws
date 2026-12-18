import { day, monthKey } from "./domain.mjs";

export function parseGrid(text, width, height) {
  const grid = text
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => line.split("\t").map((v) => v.trim()));
  if (grid.length > height || grid.some((row) => row.length > width))
    throw Error("粘贴范围超出表格，请先增加日期或调整筛选");
  if (grid.flat().some((v) => v && (!/^\d+$/.test(v) || +v > 1e7)))
    throw Error("请仅复制数量区域，数量须为 0 至 10000000 的整数");
  return grid;
}

export function openMatrix({ orders, items, show, sync, esc, opt, fmt }) {
  if (!orders.length || !items.length)
    return show(
      "批量下推交付",
      "请先准备有效且无待确认变更的月度正式订单和库存产品。",
    );
  const months = [...new Set(orders.map((o) => o.rawPeriod))].sort().reverse();
  show(
    "批量下推交付",
    `<div id="matrix">
 <div class="row"><label>需求月份<select class="tone-input" id="mxMonth">${months.map((m) => opt(m, m, monthKey())).join("")}</select></label>
 <label>查找项目<input type="search" class="tone-input" id="mxFind" placeholder="输入项目号片段，回车选择"></label>
 <label>项目号<select class="tone-input" id="mxProject"></select></label>
 <label>搜索产品<input class="tone-input" type="search" id="mxSearch" placeholder="件号、编码或名称"></label>
 <label>到货时间（北京）<input class="tone-input" type="time" id="mxTime" value="09:00" required></label></div>
 <div class="row"><button type="button" class="tone-btn" id="mxAdd">＋ 添加交付日期</button>
 <button type="button" class="tone-btn" id="mxFill">填充勾选行剩余量</button>
 <input class="tone-input" id="mxDest" placeholder="统一收货地点（可选）" maxlength="80"><button type="button" class="tone-btn" id="mxApply">应用到勾选行</button></div>
 <p>点击数量格后用 Ctrl / ⌘ + V 粘贴 Excel 数量区域。Enter 向下，Tab 向右。填充到所选日期，扣除其他日期已填量。空白和 0 不生成批次。</p>
 <div class="scroll"><table><thead></thead><tbody></tbody></table></div>
 <div id="mxTotal" role="status"></div></div>`,
    save,
    "确认批量下推",
  );
  const root = document.querySelector("#matrix"),
    $ = (q) => root.querySelector(q);
  const month = $("#mxMonth"),
    project = $("#mxProject"),
    body = $("tbody"),
    head = $("thead"),
    search = $("#mxSearch");
  let dates, rows, active, scope;
  const visible = () => rows.filter((r) => !r.tr.hidden);
  const error = (msg) =>
    (root.parentElement.querySelector(".error").textContent = msg);
  const find = $("#mxFind");
  find.oninput = () => {
    const q = find.value.trim().toLowerCase();
    for (const option of project.options)
      option.hidden = !option.text.toLowerCase().includes(q);
    error(
      [...project.options].some((o) => !o.hidden) ? "" : "该月份没有匹配的项目",
    );
  };
  find.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const matches = [...project.options].filter((o) => !o.hidden);
    const match =
      matches.find((o) => o.value === find.value.trim()) ||
      (matches.length === 1 && matches[0]);
    if (!match) {
      error("请在项目号下拉框选择匹配项目");
      project.focus();
      return;
    }
    project.value = match.value;
    if (project.value !== scope.project) reset();
  };
  function reset() {
    find.value = "";
    find.oninput();
    if (
      scope &&
      rows.some((r) => r.values.some(Boolean)) &&
      !confirm("切换项目或月份将清空本次录入，继续吗？")
    ) {
      month.value = scope.month;
      project.value = scope.project;
      return;
    }
    const candidates = orders.filter((o) => o.rawPeriod === month.value);
    const projects = [...new Set(candidates.map((o) => o.project))].sort();
    project.innerHTML = projects
      .map((p) => opt(p, p || "未指定项目", project.value))
      .join("");
    scope = { month: month.value, project: project.value };
    dates = [month.value === monthKey() ? day() : month.value + "-01"];
    active = 0;
    search.value = "";
    $("#mxDest").value = "";
    rows = candidates
      .filter((o) => o.project === project.value)
      .map((o) => {
        const mapped = o.deliverableMappings
          .map((m) =>
            items.findIndex((i) => i.site === m.site && i.sku === m.sku),
          )
          .filter((i) => i >= 0);
        const choices = o.mappings.length ? mapped : items.map((_, i) => i);
        return {
          o,
          choices,
          idx: mapped.length === 1 ? mapped[0] : "",
          dest: o.dest,
          checked: false,
          values: [""],
        };
      });
    draw();
  }
  function draw() {
    error("");
    head.innerHTML = `<tr><th><input type="checkbox" aria-label="全选可见产品"></th><th>客户 / 件号 / 需求编号</th><th>仓库 / 产品</th><th>收货地点</th><th>月需求 / 未下推</th>
  ${dates.map((v, j) => `<th><input type="radio" name="fillDate" aria-label="填充第${j + 1}列" ${active === j ? "checked" : ""}><input type="date" required aria-label="交付日期${j + 1}" value="${v}">${dates.length > 1 ? '<button type="button" aria-label="删除日期">×</button>' : ""}</th>`).join("")}<th>本次合计</th><th>下推后剩余</th><th>本次追加</th></tr>`;
    dates.forEach((_, j) => {
      const th = head.rows[0].cells[5 + j];
      th.querySelector("[type=radio]").onchange = () => (active = j);
      th.querySelector("[type=date]").oninput = (e) =>
        (dates[j] = e.target.value);
      if (dates.length > 1)
        th.querySelector("button").onclick = () => {
          if (
            rows.some((r) => +r.values[j]) &&
            !confirm("删除此日期和对应数量？")
          )
            return;
          dates.splice(j, 1);
          rows.forEach((r) => r.values.splice(j, 1));
          active = 0;
          draw();
        };
    });
    head.querySelector("[type=checkbox]").onchange = (e) => {
      visible().forEach(
        (r) => (r.check.checked = r.checked = e.target.checked),
      );
      update();
    };
    body.replaceChildren();
    rows.forEach((r) => {
      const { o } = r,
        tr = (r.tr = body.insertRow());
      tr.innerHTML = `<td><input aria-label="勾选 ${esc(o.id)}" type="checkbox"></td><td>${esc(o.customer)} · ${esc(o.part)}<small>${esc(o.id)}</small></td>
   <td><select class="tone-input">${opt("", r.choices.length ? "请选择产品" : "无可交付版本", r.idx)}${r.choices.map((i) => opt(i, [items[i].site, items[i].sku, items[i].name].join(" · "), r.idx)).join("")}</select></td>
   <td><input class="tone-input dest" maxlength="80" value="${esc(r.dest)}"></td><td>${fmt(o.qty)} / ${fmt(o.balance)}</td>
   ${r.values.map((v, j) => `<td><input class="tone-input qty" aria-label="${esc(o.id)} 第${j + 1}列数量" inputmode="numeric" value="${esc(v)}"></td>`).join("")}<td></td><td></td><td></td>`;
      r.check = tr.querySelector("input");
      r.check.checked = r.checked;
      r.check.onchange = () => {
        r.checked = r.check.checked;
        update();
      };
      tr.querySelector("select").onchange = (e) => {
        r.idx = e.target.value === "" ? "" : +e.target.value;
        update();
      };
      tr.querySelector(".dest").oninput = (e) => (r.dest = e.target.value);
      r.cells = [...tr.querySelectorAll(".qty")];
      r.cells.forEach((cell, j) => {
        cell.onfocus = () => {
          active = j;
          head.querySelectorAll("[type=radio]")[j].checked = true;
          cell.select();
        };
        cell.oninput = () => {
          r.values[j] = cell.value;
          r.checked = r.check.checked = true;
          update();
        };
        cell.onkeydown = (e) => {
          if (e.key !== "Enter" && (e.key !== "Tab" || e.shiftKey)) return;
          const list = visible(),
            next = list[list.indexOf(r) + 1];
          const target =
            e.key === "Enter"
              ? next?.cells[j]
              : r.cells[j + 1] || next?.cells[0];
          if (target || e.key === "Enter") e.preventDefault();
          target?.focus();
        };
        cell.onpaste = (e) => {
          e.preventDefault();
          try {
            const targets = visible().slice(visible().indexOf(r));
            const grid = parseGrid(
              e.clipboardData.getData("text/plain"),
              dates.length - j,
              targets.length,
            );
            grid.forEach((line, i) =>
              line.forEach((v, k) => {
                const t = targets[i];
                t.values[j + k] = t.cells[j + k].value = v;
                t.checked = t.check.checked = true;
              }),
            );
            error("");
            update();
          } catch (err) {
            error(err.message);
          }
        };
      });
    });
    filter();
  }
  function filter() {
    const q = search.value.trim().toLowerCase();
    for (const r of rows) {
      const o = r.o;
      r.tr.hidden =
        !!q &&
        ![
          o.project,
          o.customer,
          o.part,
          o.id,
          ...(r.idx === "" ? r.choices : [r.idx]).map(
            (i) => items[i].sku + " " + items[i].name,
          ),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q);
    }
    update();
  }
  function update() {
    let total = 0,
      extra = 0,
      count = 0,
      hidden = 0;
    for (const r of rows) {
      const sum = r.checked
        ? r.values.reduce((n, v) => n + (Number(v) || 0), 0)
        : 0;
      const add = Math.max(0, sum - r.o.balance);
      const cells = r.tr.cells;
      cells[cells.length - 3].textContent = fmt(sum);
      cells[cells.length - 2].textContent = fmt(Math.max(0, r.o.balance - sum));
      cells[cells.length - 1].textContent = fmt(add);
      r.tr.classList.toggle("excess", add > 0);
      total += sum;
      extra += add;
      if (r.checked) count += r.values.filter((v) => +v > 0).length;
      if (sum && r.tr.hidden) hidden++;
    }
    head.querySelector("[type=checkbox]").checked =
      visible().length > 0 && visible().every((r) => r.checked);
    $("#mxTotal").textContent =
      `显示 ${visible().length} 行 · 已选 ${count} 批 · 合计 ${fmt(total)} 件 · 本次追加 ${fmt(extra)} 件${hidden ? "（包含筛选隐藏的 " + hidden + " 行）" : ""}`;
  }
  function save() {
    if (dates.some((v) => !v) || new Set(dates).size !== dates.length)
      throw Error("请填写日期且不要重复");
    const batches = [];
    for (const r of rows.filter((r) => r.checked)) {
      r.values.forEach((v, j) => {
        if (!v) return;
        if (!/^\d+$/.test(v) || +v > 1e7)
          throw Error(r.o.id + " 数量须为 0 至 10000000 的整数");
        if (!+v) return;
        if (r.idx === "" || !r.dest.trim())
          throw Error(r.o.id + " 请选择产品并填写收货地点");
        const { sku, site } = items[r.idx];
        batches.push({
          po: r.o.id,
          site,
          sku,
          dest: r.dest,
          qty: +v,
          when: dates[j] + "T" + $("#mxTime").value,
        });
      });
    }
    if (!batches.length || batches.length > 500)
      throw Error("每次请录入 1 至 500 个批次");
    if (!confirm($("#mxTotal").textContent + "，确认下推？")) return;
    return sync({
      type: "batch",
      ...scope,
      id: "DL-" + Date.now(),
      rows: batches,
    });
  }
  month.onchange = project.onchange = reset;
  search.oninput = filter;
  $("#mxAdd").onclick = () => {
    const last = dates.at(-1);
    dates.push(
      last
        ? new Date(Date.parse(last) + 86400000).toISOString().slice(0, 10)
        : "",
    );
    rows.forEach((r) => r.values.push(""));
    active = dates.length - 1;
    draw();
    head
      .querySelectorAll("[type=date]")
      [active].scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  $("#mxFill").onclick = () => {
    for (const r of visible().filter((r) => r.checked)) {
      const other = r.values.reduce(
        (n, v, j) => n + (j === active ? 0 : +v),
        0,
      );
      r.cells[active].value = r.values[active] = String(
        Math.max(0, r.o.balance - other) || "",
      );
    }
    update();
  };
  $("#mxApply").onclick = () => {
    for (const r of visible().filter((r) => r.checked))
      r.dest = r.tr.querySelector(".dest").value = $("#mxDest").value;
  };
  reset();
}
