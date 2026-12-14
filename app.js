import readXlsxFile, { readSheetNames } from "read-excel-file";
import { instantPreview, exportTime } from "./instant.mjs";
import {
  createElement,
  LayoutDashboard,
  ClipboardList,
  Truck,
  Factory,
  Boxes,
  Warehouse,
  History,
  Bell,
  ChevronRight,
  CalendarDays,
  Plus,
  Upload,
  ArrowRight,
  Menu,
  X,
  RefreshCw,
  Clock3,
  PackageOpen,
  CircleAlert,
  LogOut,
  Download,
  ScanLine,
  PackageCheck,
  ShieldAlert,
  ChartNoAxesCombined,
} from "lucide";
import Papa from "papaparse";
import { parseStock, stockTemplate } from "./stock-csv.mjs";
import {
  inventoryPreview,
  previewStock,
  analyze,
  day,
  sample,
  apply,
  kinds,
  can,
  key,
} from "./domain.mjs";
const $ = (s) => document.querySelector(s),
  modal = $("dialog");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (i, n = 18) =>
  createElement(i, { width: n, height: n, "stroke-width": 1.8 }).outerHTML;
const btn = (t, a, c = "", i) =>
  '<button type="button" data-a="' +
  esc(a) +
  '" class="' +
  c +
  '">' +
  (i ? icon(i, 17) : "") +
  t +
  "</button>";
const tag = (t, c = "purple") => '<span class="tag ' + c + '">' + t + "</span>";
const pages = [
  "工作台",
  "客户需求",
  "交付计划",
  "生产计划",
  "物料齐套",
  "库存管理",
  "异常中心",
  "操作记录",
];
const icons = [
  LayoutDashboard,
  ClipboardList,
  Truck,
  Factory,
  Boxes,
  Warehouse,
  Bell,
  History,
];
const types = {
  order: "新增需求",
  batch: "拆分交付",
  plan: "新增生产计划",
  revise: "调整完工日",
  item: "建立库存档案",
  lead: "调整采购周期",
  count: "核实库存",
  instant: "金蝶即时库存",
  inventory: "金蝶余额更新",
  importStock: "导入库存",
  ship: "登记发货",
  receive: "客户收货",
  finish: "完工入库",
  bom: "维护 BOM",
};
const offline = OFFLINE_DEMO,
  storageKey = "ways-demo-v2";
let periodMode = "",
  periodDay = day(),
  s,
  d,
  page = 0,
  site = "",
  range = 7,
  q = "",
  timer,
  risks,
  orders,
  batches,
  plans,
  items,
  parts,
  filter = "",
  busy = false;
const quantityFormat = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 4,
});
const fmt = (n) => quantityFormat.format(n);
function toast(m) {
  clearTimeout(timer);
  $("#toast").textContent = m;
  timer = setTimeout(() => ($("#toast").textContent = ""), 3100);
}
function show(title, html, submit, label = "保存") {
  modal.innerHTML =
    '<div class="between"><h2>' +
    title +
    "</h2>" +
    btn(icon(X), "close", "flat") +
    "</div>" +
    (submit
      ? "<form>" +
        html +
        '<div class="error"></div><button class="primary">' +
        label +
        "</button></form>"
      : '<div class="stack">' + html + "</div>");
  if (!modal.open) modal.showModal();
  if (submit)
    $("form").onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const form = e.target;
      const data = Object.fromEntries(new FormData(form));
      for (const input of form.querySelectorAll("[type=number]"))
        data[input.name] = input.valueAsNumber;
      try {
        await submit(data);
      } catch (err) {
        if ($(".error")) $(".error").textContent = err.message;
        else toast(err.message);
      } finally {
        busy = false;
      }
    };
}
const sessionKey = "ways-session";
if (!offline) sessionStorage.removeItem("ways");
const authorization = () =>
  "Bearer " + (sessionStorage.getItem(sessionKey) || "");
async function sync(a) {
  let next;
  if (offline) {
    next = JSON.parse(localStorage.getItem(storageKey)) || {
      ...sample(),
      user: { name: "演示管理员", role: "管理员" },
      demo: true,
    };
    if (a) {
      if (s.version !== next.version) throw Error("请先刷新");
      apply(next, a);
    }
    localStorage.setItem(storageKey, JSON.stringify(next));
  } else {
    const r = await fetch("/api", {
      method: a ? "POST" : "GET",
      headers: {
        Authorization: authorization(),
        "Content-Type": "application/json",
      },
      body: a ? JSON.stringify({ ...a, version: s.version }) : undefined,
    });
    next = await r.json();
    if (r.status === 401) {
      sessionStorage.removeItem(sessionKey);
      login(new URLSearchParams(location.search).get("activate") === "1");
      return;
    }
    if (!r.ok) throw Error(next.error || "服务暂不可用");
  }
  s = next;
  modal.close();
  render();
  if (a)
    toast(
      a.type === "inventory" || a.type === "instant"
        ? "金蝶余额已核对，协同台账未变"
        : "已保存，计划与库存已更新",
    );
}
function login(activate = false) {
  document.querySelector("article").innerHTML = "";
  s = null;
  show(
    activate ? "首次激活账号" : "登录 Ways SCM",
    field(
      "用户名",
      "name",
      "text",
      "",
      'autocomplete="username" autocapitalize="none" spellcheck="false"',
    ) +
      field(
        activate ? "初始密码（6 位）" : "密码",
        "password",
        "password",
        "",
        'autocomplete="current-password"',
      ) +
      (activate
        ? field(
            "一次性激活码",
            "activationCode",
            "password",
            "",
            'autocomplete="off"',
          ) +
          field(
            "新密码（至少 9 位）",
            "newPassword",
            "password",
            "",
            'autocomplete="new-password" minlength="9"',
          ) +
          field(
            "确认新密码",
            "confirmPassword",
            "password",
            "",
            'autocomplete="new-password"',
          ) +
          btn("返回登录", "login", "flat")
        : btn("首次激活账号", "activate", "flat")),
    async ({
      name,
      password,
      activationCode,
      newPassword,
      confirmPassword,
    }) => {
      if (!name.trim()) throw Error("请填写用户名");
      const a = { name: name.trim(), password };
      if (activate) {
        if (password.length !== 6) throw Error("请输入 6 位初始密码");
        if (newPassword !== confirmPassword) throw Error("两次新密码不一致");
        a.activationCode = activationCode.trim();
        a.newPassword = newPassword;
      } else if (password.length === 6) {
        login(true);
        const fields = modal.querySelector("form").elements;
        fields.name.value = a.name;
        fields.password.value = password;
        fields.activationCode.focus();
        return;
      } else if (password.length < 9)
        throw Error("请输入 6 位初始密码或至少 9 位的正式密码");

      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(a),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "登录失败");
      if (activate) history.replaceState(null, "", location.pathname);
      sessionStorage.setItem(sessionKey, result.token);
      await sync();
    },
    activate ? "激活并登录" : "登录",
  );
}
modal.oncancel = (e) => {
  if (!s) e.preventDefault();
};
const badge = (i, c, n = 21) =>
  '<div class="badge ' + c + '">' + icon(i, n) + "</div>";
const go = (p, f = "") => {
  page = +p;
  filter = f;
  q = "";
  modal.close();
  render();
  window.scrollTo(0, 0);
};
const allow = (t) => can(s.user.role, t);
const act = (t, id = "", c = "primary", label = types[t], i) =>
  allow(t) ? btn(label, t + ":" + id, c, i) : "";
function within(dt) {
  if (!periodMode) return true;
  if (periodMode === "月") return dt.slice(0, 7) === periodDay.slice(0, 7);
  if (periodMode === "日") return dt.slice(0, 10) === periodDay;
  const diff =
    (Date.parse(dt.slice(0, 10)) - Date.parse(periodDay)) / 86400000 +
    ((new Date(periodDay).getUTCDay() + 6) % 7);
  return diff >= 0 && diff < 7;
}
const progress = (a, b) =>
  '<div class="row"><progress max="100" value="' +
  Math.round((100 * a) / b) +
  '"></progress>' +
  Math.round((100 * a) / b) +
  "%</div>";
function calculate() {
  d = analyze(s);
  const match = (r) => !site || r.site === site;
  batches = d.batches.filter(match);
  plans = d.plans.filter(match);
  items = s.items.filter(match);
  orders = d.orders.filter((o) => page !== 1 || within(o.period));
  parts = plans.flatMap((p) =>
    p.parts.filter((m) => m.need).map((m) => ({ ...m, p })),
  );
  risks = [];
  function risk(c, i, title, detail, a) {
    risks.push({ c, i, title, detail, a });
  }
  for (const b of batches.filter((b) => b.late))
    risk(
      "red",
      Clock3,
      "客户收货逾期",
      b.order.customer +
        " · " +
        b.id +
        " · 未收 " +
        fmt(b.qty - b.received) +
        " 件",
      "delivery:" + b.id,
    );
  for (const m of parts.filter((m) => m.gap))
    risk(
      "orange",
      Boxes,
      m.material.verified ? "生产物料不足" : "物料库存待核实",
      m.p.id + " · " + m.material.name + " 缺 " + fmt(m.gap) + " 件",
      "production:" + m.p.id,
    );
  for (const p of plans.filter(
    (p) => p.left && (!p.item.verified || !p.parts.length || p.due < day()),
  ))
    risk(
      "red",
      ShieldAlert,
      !p.parts.length
        ? "未维护 BOM"
        : !p.item.verified
          ? "成品库存待核实"
          : "生产计划延期",
      p.id + " · " + p.item.name,
      "production:" + p.id,
    );
  for (const b of batches.filter((b) => !b.late && b.gap))
    risk(
      "blue",
      Truck,
      "交付库存缺口",
      b.id + " · " + b.item.name + " 缺 " + fmt(b.gap) + " 件",
      "delivery:" + b.id,
    );
  for (const i of items.filter((i) => !i.verified))
    risk(
      "orange",
      PackageOpen,
      "库存待核实",
      i.site + " · " + i.name,
      "stock:" + s.items.indexOf(i),
    );
  if (!site)
    for (const o of d.orders.filter((o) => o.balance && o.kind === kinds[0]))
      risk(
        "purple",
        ClipboardList,
        "订单未完全分批",
        o.id + " · 剩余 " + fmt(o.balance) + " 件",
        "demand:" + o.id,
      );
}

const opt = (v, label, selected) =>
  '<option value="' +
  esc(v) +
  '" ' +
  (v === selected ? "selected" : "") +
  ">" +
  esc(label) +
  "</option>";
function render() {
  calculate();
  if (page === 2) batches = batches.filter((b) => within(b.when));
  if (page === 3) plans = plans.filter((p) => within(p.due));
  $("nav").innerHTML = pages
    .map(
      (p, i) =>
        (({
          0: "<small>概览</small>",
          1: "<small>业务管理</small>",
          6: "<small>监督与追溯</small>",
        })[i] || "") +
        btn(
          p + (i === 6 ? "<em>" + risks.length + "</em>" : ""),
          "go:" + i,
          page === i ? "active" : "",
          icons[i],
        ),
    )
    .join("");
  $("#side").innerHTML =
    btn("导出当前数据", "export", "", Download) +
    '<div class="box"><div class="row">' +
    icon(ScanLine) +
    " " +
    (s.demo ? "演示空间" : "公司空间") +
    "</div><p>" +
    (offline
      ? "本机数据 · 离线演示"
      : s.demo
        ? "Workers 本地演示"
        : "Workers · 独立台账") +
    "</p></div>";
  $("header").innerHTML =
    btn(icon(Menu), "menu", "mob flat") +
    '<span class="crumb">供应链协同 ' +
    icon(ChevronRight, 14) +
    "</span><b>" +
    pages[page] +
    '</b><div class="user"><span class="row">' +
    icon(CalendarDays, 16) +
    day().replaceAll("-", " / ") +
    "</span>" +
    btn(icon(RefreshCw, 17), "reload", "flat") +
    btn(icon(Bell, 19), "go:6", "flat " + (risks.length ? "bell" : "")) +
    '<span class="avatar">' +
    esc(s.user.name[0]) +
    "</span><b>" +
    esc(s.user.name) +
    "</b>" +
    (!s.demo ? btn(icon(LogOut), "exit", "flat") : "") +
    "</div>";
  const pick =
    '<select id="site">' +
    opt("", "全部仓库", site) +
    [...new Set(s.items.map((i) => i.site))]
      .map((v) => opt(v, v, site))
      .join("") +
    "</select>";
  $("article").innerHTML =
    '<div class="between title"><div><h1>' +
    ["供应链总览", ...pages.slice(1)][page] +
    "</h1><p>" +
    [
      "查看交付进度、生产安排与待处理风险",
      "各类需求独立登记，仅正式订单参与分批交付",
      "按主机厂要求到货时间排序 · 北京时间",
      "按完工日期优先分配物料，支持半成品与备货计划",
      "按单层 BOM 汇总，未核实库存不参与齐套",
      "按仓库独立核实库存，库存变动仅用于协同试算",
      "按交付、生产、库存和订单逐项核查",
      "记录各岗位提交的业务变更",
    ][page] +
    '</p></div><div class="row">' +
    (![1, 7].includes(page) ? pick : "") +
    ([0, 1].includes(page)
      ? (page === 1 && allow("order")
          ? btn("导入 CSV", "import", "", Upload)
          : "") + act("order", "", "primary", "新增需求", Plus)
      : page === 3
        ? act("plan", "", "primary", "新增计划", Plus)
        : page === 5
          ? act("importStock", "", "primary", "导入库存", Upload) +
            act("item", "", "", "新增物料", Plus)
          : page === 2
            ? btn("从订单分批", "go:1", "primary", Plus)
            : "") +
    '</div></div><div id="body"></div>';
  $("#body").innerHTML =
    page === 0 ? home() : page === 6 ? riskList(false) : listing(page);
  if ($("#mode")) {
    $("#mode").onchange = (e) => {
      periodMode = e.target.value;
      render();
    };
    $("#date").onchange = (e) => {
      if (e.target.value) {
        periodDay = e.target.value;
        render();
      }
    };
  }
  if ($("#site"))
    $("#site").onchange = (e) => {
      site = e.target.value;
      render();
    };
  if ($("#search"))
    $("#search").oninput = (e) => {
      q = e.target.value;
      search();
    };
  search();
  if ($("#range"))
    $("#range").onchange = (e) => {
      range = +e.target.value;
      render();
    };
}
function search() {
  for (const tr of document.querySelectorAll("tbody tr"))
    tr.hidden = !tr.textContent.toLowerCase().includes(q.toLowerCase());
}
function riskList(short) {
  return (
    '<section class="box"><div class="between"><h2>待处理异常 <em>' +
    risks.length +
    "</em></h2>" +
    (short ? btn("全部" + icon(ChevronRight, 14), "go:6", "flat") : "") +
    '</div><div style="height:8px"></div>' +
    (risks
      .slice(0, short ? 4 : undefined)
      .map(
        (r) =>
          '<div class="risk" data-a="' +
          esc(r.a) +
          '">' +
          badge(r.i, r.c, 18) +
          "<div><b>" +
          r.title +
          "</b><small>" +
          esc(r.detail) +
          "</small></div>" +
          icon(ChevronRight, 16) +
          "</div>",
      )
      .join("") || '<div class="empty">当前暂无异常</div>') +
    "</section>"
  );
}
function chart() {
  const data = Array.from({ length: range }, (_, i) => {
    const dt = day(i),
      list = batches.filter((b) => b.when.startsWith(dt));
    return [
      dt,
      list.reduce((n, b) => n + b.qty, 0),
      list.reduce((n, b) => n + b.sent, 0),
    ];
  });
  const step = Math.max(
    1,
    Math.ceil(Math.max(...data.map((a) => a[1])) / 400) * 100,
  );
  const dx = 570 / range,
    w = dx * 0.24;
  return (
    '<section class="box"><div class="between"><h2>交付计划与发运</h2><select id="range">' +
    [7, 14].map((n) => opt(n, "未来 " + n + " 天", range)).join("") +
    '</select></div><div class="legend"><span><i style="color:#655bed"></i>计划交付</span><span><i style="color:#34c6ac"></i>已发货</span><span style="margin-left:auto">单位 / 件</span></div><svg class="chart" viewBox="0 0 620 195" preserveAspectRatio="none" fill="#8993a8" font-size="12">' +
    [0, 1, 2, 3, 4]
      .map(
        (n) =>
          '<path d="M46 ' +
          (160 - 36 * n) +
          'h570" stroke="#e7ebf2" stroke-dasharray="4 4"/><text x="36" y="' +
          (164 - 36 * n) +
          '" text-anchor="end">' +
          fmt(n * step) +
          "</text>",
      )
      .join("") +
    data
      .map(([dt, a, b], i) => {
        const x = 46 + dx * (i + 0.5);
        return (
          "<g><title>" +
          dt +
          " 计划 " +
          a +
          " 已发 " +
          b +
          "</title>" +
          [a, b]
            .map(
              (v, j) =>
                '<rect x="' +
                (x + (j ? 2 : -w - 2)) +
                '" y="' +
                (160 - (v / step) * 36) +
                '" width="' +
                w +
                '" height="' +
                (v / step) * 36 +
                '" rx="4" fill="' +
                (j ? "#34c6ac" : "#655bed") +
                '"/>',
            )
            .join("") +
          '<text x="' +
          x +
          '" y="185" text-anchor="middle">' +
          dt.slice(5).replace("-", "/") +
          "</text></g>"
        );
      })
      .join("") +
    "</svg></section>"
  );
}
function home() {
  const open = batches.filter((b) => b.received < b.qty),
    running = plans.filter((p) => p.left),
    lacking = parts.filter((m) => m.gap);
  const cards = [
    [
      "待交付批次",
      open.length,
      "批",
      "今日到货",
      open.filter((b) => b.when.startsWith(day())).length,
      Truck,
      "purple",
      2,
    ],
    [
      "未完生产计划",
      running.length,
      "单",
      "已齐套",
      running.filter((p) => p.ready === p.left).length,
      Factory,
      "blue",
      3,
    ],
    [
      "缺料明细",
      lacking.length,
      "项",
      "超 90 天物料",
      lacking.filter((m) => m.material.lead > 90).length,
      Boxes,
      "orange",
      4,
    ],
    [
      "待核实库存",
      items.filter((i) => !i.verified).length,
      "项",
      "已核实",
      items.filter((i) => i.verified).length,
      Warehouse,
      "green",
      5,
    ],
  ];
  return (
    '<div class="grid">' +
    cards
      .map(
        ([title, n, unit, label, v, i, c, p]) =>
          '<section class="box stat" data-a="go:' +
          p +
          '">' +
          badge(i, c) +
          '<div class="muted">' +
          title +
          '</div><div class="num">' +
          n +
          "<small>" +
          unit +
          "</small></div><small>" +
          label +
          ' <b class="' +
          c +
          '" style="background:none">' +
          v +
          "</b> " +
          unit +
          "</small></section>",
      )
      .join("") +
    '</div><div class="middle">' +
    chart() +
    riskList(true) +
    "</div>" +
    listing(2, true)
  );
}
const status = (b) =>
  b.received === b.qty
    ? tag("已交付", "green")
    : b.late
      ? tag("收货逾期", "red")
      : b.sent === b.qty
        ? tag("运输中", "blue")
        : b.gap
          ? tag("库存不足", "orange")
          : tag("待发货");
const when = (b) => esc(b.when.replace("T", " "));
function listing(p, short = false) {
  let heads, rows;
  if (p === 1) {
    heads = "需求编号 类型 客户 客户件号 需求日期 数量 未分批 交付负责人";
    rows = orders.map((o) => [
      "demand:" + o.id,
      esc(o.id),
      tag(o.kind, o.kind === kinds[0] ? "purple" : "blue"),
      esc(o.customer),
      esc(o.part),
      o.period,
      fmt(o.qty),
      o.kind === kinds[0] ? fmt(o.balance) : "—",
      esc(o.owner),
    ]);
  } else if (p === 2) {
    heads = "交付批次 客户 产品 要求到货 计划数量 已收进度 状态 可发量";
    rows = (
      short ? batches.filter((b) => b.received !== b.qty).slice(0, 6) : batches
    ).map((b) => [
      "delivery:" + b.id,
      esc(b.id),
      esc(b.order.customer),
      esc(b.item.name),
      when(b).slice(5),
      fmt(b.qty),
      progress(b.received, b.qty),
      status(b),
      fmt(b.ready),
    ]);
  } else if (p === 3) {
    heads = "计划单号 仓库 产品 计划完工 数量 完工进度 齐套可做 负责人";
    rows = plans.map((p) => [
      "production:" + p.id,
      esc(p.id),
      esc(p.site),
      esc(p.item.name),
      p.due,
      fmt(p.qty),
      progress(p.done, p.qty),
      !p.left
        ? tag("已完成", "green")
        : !p.parts.length
          ? tag("无 BOM", "red")
          : tag(fmt(p.ready), p.ready < p.left ? "orange" : "green"),
      esc(p.owner),
    ]);
  } else if (p === 4) {
    heads = "生产计划 物料编码 物料名称 仓库 采购周期 需求 已分配 缺口";
    rows = parts
      .sort((a, b) => b.gap - a.gap)
      .map((m) => [
        "production:" + m.p.id,
        esc(m.p.id),
        esc(m.sku),
        esc(m.material.name),
        esc(m.p.site),
        m.material.lead + " 天",
        fmt(m.need),
        fmt(m.held),
        tag(fmt(m.gap), m.gap ? "red" : "green"),
      ]);
  } else if (p === 5) {
    heads =
      "物料编码 物料名称 仓库 单位 台账数量 金蝶余额 金蝶可用量 差额 未分配 核实状态 采购周期 BOM";
    rows = items.map((i) => [
      "stock:" + s.items.indexOf(i),
      esc(i.sku),
      esc(i.name),
      esc(i.site),
      esc(i.unit || "—"),
      fmt(i.stock),
      i.erp ? fmt(i.erp.stock) : "—",
      i.erp?.available != null ? fmt(i.erp.available) : "—",
      i.erp && i.verified
        ? tag(
            fmt(i.erp.stock - i.stock),
            i.erp.stock === i.stock ? "green" : "orange",
          )
        : "—",
      fmt(d.available.get(key(i.site, i.sku))),
      i.verified ? tag("已核实", "green") : tag("待核实", "orange"),
      i.lead + " 天",
      i.bom.length + " 项",
    ]);
  } else {
    heads = "时间 操作人 操作 对象 数量 备注";
    rows = s.logs.map((l) => [
      "",
      new Date(l.time).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }),
      esc(l.user),
      types[l.type],
      esc(l.ref),
      l.qty,
      esc(l.note),
    ]);
  }
  return (
    (p === 5 ? inventoryStatus() : "") +
    '<section class="box table"><div class="between bar"><h2>' +
    (short
      ? "近期交付跟踪"
      : pages[p] + " <small>共 " + rows.length + " 条</small>") +
    "</h2>" +
    (short
      ? btn("查看全部 " + icon(ArrowRight, 15), "go:2", "flat")
      : '<div class="row">' +
        (p <= 3
          ? '<select id="mode">' +
            opt("", "全部日期", periodMode) +
            ["日", "周", "月"]
              .map((v) => opt(v, "按" + v, periodMode))
              .join("") +
            '</select><input type="date" id="date" value="' +
            periodDay +
            '" ' +
            (!periodMode ? "disabled" : "") +
            ">"
          : "") +
        '<input id="search" placeholder="搜索当前列表" value="' +
        esc(q) +
        '"></div>') +
    '</div><div class="scroll"><table><thead><tr>' +
    heads
      .split(" ")
      .map((h) => "<th>" + h + "</th>")
      .join("") +
    "<th></th></tr></thead><tbody>" +
    rows
      .map(
        ([a, ...cells]) =>
          "<tr " +
          (a ? 'data-a="' + esc(a) + '"' : "") +
          ">" +
          cells.map((v) => "<td>" + v + "</td>").join("") +
          "<td>" +
          (a ? icon(ChevronRight, 15) : "") +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table>" +
    (rows.length ? "" : '<div class="empty">暂无记录</div>') +
    "</div></section>"
  );
}
const field = (t, n, type = "text", v = "", extra = "") =>
  "<label>" +
  t +
  '<input required name="' +
  n +
  '" type="' +
  type +
  '" value="' +
  esc(v) +
  '" ' +
  extra +
  "></label>";
const select = (t, n, opts) =>
  "<label>" +
  t +
  '<select required name="' +
  n +
  '">' +
  opts +
  "</select></label>";
const pair = (a, b) => '<div class="pair">' + a + b + "</div>";
const number = (t, n, v = "", min = 1) =>
  field(t, n, "number", v, 'min="' + min + '"');
const notice = (html) => '<div class="notice">' + html + "</div>";
const detail = (...rows) =>
  notice(
    rows
      .map(
        ([k, v]) =>
          '<div class="between"><span class="muted">' +
          k +
          "</span><b>" +
          esc(v) +
          "</b></div>",
      )
      .join(""),
  );
const info = (i) => esc(i.sku + " · " + i.name) + "<p>" + esc(i.site) + "</p>";
const choose = () =>
  select(
    "确认适用的仓库与内部编码",
    "idx",
    s.items
      .map((i, n) => opt(n, i.site + " / " + i.sku + " " + i.name))
      .join(""),
  );
const ref = () => field("依据单号或说明", "ref");
const owner = () => field("负责人", "owner", "text", s.user.name);
const skuData = (a) => {
  const { site, sku } = s.items[a.idx];
  return { ...a, sku, site };
};
const idField = (label, prefix) =>
  field(label, "id", "text", prefix + "-" + Date.now().toString().slice(-7));
function command(type, id) {
  const o = d.orders.find((o) => o.id === id),
    b = d.batches.find((b) => b.id === id),
    p = d.plans.find((p) => p.id === id),
    i = s.items[+id];
  const edit = (html, transform = (a) => a) =>
    show(types[type], html, (a) => sync({ ...transform(a), type }));
  switch (type) {
    case "order":
      return edit(
        pair(
          select("需求类型", "kind", kinds.map((k) => opt(k, k)).join("")),
          field("唯一编号（含订单行）", "id"),
        ) +
          pair(field("客户", "customer"), field("客户件号", "part")) +
          pair(
            number("需求数量（件）", "qty"),
            field("需求日期 / 期间首日", "period", "date", day()),
          ) +
          owner(),
        (a) => ({ rows: [a] }),
      );
    case "demand":
      return show(
        esc(o.id),
        detail(
          ["客户", o.customer],
          ["客户件号", o.part],
          ["需求", o.kind + " · " + o.qty + " 件"],
          ["日期", o.period],
          ["负责人", o.owner],
        ) +
          d.batches
            .filter((b) => b.po === id)
            .map((b) =>
              btn(when(b) + " · " + b.qty + " 件", "delivery:" + b.id),
            )
            .join("") +
          (o.kind === kinds[0] && o.balance
            ? act("batch", id, "primary", "分配剩余 " + o.balance + " 件")
            : ""),
      );
    case "batch":
    case "plan":
      if (!s.items.length) return show("请先建档", btn("打开库存管理", "go:5"));
      if (type === "batch")
        return edit(
          notice(
            esc(o.customer + " · " + o.part) +
              "，剩余 " +
              o.balance +
              " 件。请人工确认内部版本可交付。",
          ) +
            idField("批次编号", "DL") +
            choose() +
            field("主机厂收货地点", "dest") +
            field(
              "要求到货时间（北京时间）",
              "when",
              "datetime-local",
              o.period + "T09:00",
            ) +
            number("分配数量", "qty", o.balance),
          (a) => ({ ...skuData(a), po: id }),
        );
      return edit(
        idField("计划单号", "PP") +
          choose() +
          pair(
            number("生产数量", "qty"),
            field("计划完工日", "due", "date", day()),
          ) +
          owner() +
          notice(
            "独立登记成品或半成品计划。请先核对已有计划，未完工数量不计入可发库存。",
          ),
        skuData,
      );
    case "delivery":
      return show(
        esc(id),
        info(b.item) +
          detail(
            ["订单行", b.po],
            ["客户", b.order.customer],
            ["收货点", b.dest],
            ["到货时间", when(b)],
            ["计划 / 发货 / 收货", [b.qty, b.sent, b.received].join(" / ")],
            ["可发 / 缺口", b.ready + " / " + b.gap],
          ) +
          status(b) +
          (b.ready ? act("ship", id) : "") +
          (b.sent > b.received ? act("receive", id) : "") +
          btn("查看来源需求", "demand:" + b.po),
      );
    case "ship":
    case "receive":
    case "finish": {
      const max =
        type === "ship"
          ? b.ready
          : type === "receive"
            ? b.sent - b.received
            : p.ready;
      return edit(
        notice(
          esc(id) +
            " · " +
            (type === "finish"
              ? "试算将扣减 BOM 用料并增加成品。"
              : type === "ship"
                ? "登记发货将扣减协同库存。"
                : "按主机厂实际签收数量登记。") +
            "不会写入金蝶。",
        ) +
          number("本次数量（最多 " + max + "）", "qty", max) +
          ref(),
        (a) => ({ ...a, id }),
      );
    }
    case "production":
      return show(
        esc(id),
        info(p.item) +
          detail(
            ["完工日", p.due],
            ["计划 / 已完成", p.qty + " / " + p.done],
            ["当前可做", p.ready],
          ) +
          (!p.item.verified ? notice("产出物料库存尚未核实") : "") +
          (p.parts
            .map((m) =>
              btn(
                esc(m.sku) + " · 需 " + m.need + " · 缺 " + m.gap,
                "stock:" + s.items.indexOf(m.material),
              ),
            )
            .join("") || notice("暂无 BOM，请由技术人员核实维护。")) +
          btn("查看产出物料", "stock:" + s.items.indexOf(p.item)) +
          (p.ready ? act("finish", id) : "") +
          (p.left ? act("revise", id, "") : ""),
      );
    case "revise":
      return edit(field("新完工日期", "due", "date", p.due) + ref(), (a) => ({
        ...a,
        id,
      }));
    case "item":
      return edit(
        field("工厂及仓库名称", "site", "text", site) +
          pair(field("内部物料编码", "sku"), field("物料名称", "name")) +
          pair(
            number("台账数量", "stock", 0, 0),
            number("采购周期（天）", "lead", 0, 0),
          ) +
          notice("新增档案处于待核实状态。"),
      );
    case "stock":
      return show(
        "库存详情",
        info(i) +
          detail(
            ["台账数量", i.stock],
            ...(i.erp
              ? [
                  ["金蝶余额 · " + i.erp.source, fmt(i.erp.stock)],
                  ["快照时间（北京）", beijing(i.erp.asOf)],
                ]
              : []),
            ["未分配可用", d.available.get(key(i.site, i.sku))],
            ["采购周期", i.lead + " 天"],
            ["状态", i.verified ? "已核实" : "待核实"],
          ) +
          lotDetails(i) +
          notice(
            "单件 BOM<br>" +
              (i.bom.map((m) => esc(m.sku) + " × " + m.rate).join("<br>") ||
                "尚未维护"),
          ) +
          act("lead", id) +
          act("count", id) +
          act("bom", id, ""),
      );
    case "lead":
      return edit(
        info(i) + number("采购周期（天）", "lead", i.lead, 0),
        (a) => ({ ...a, site: i.site, sku: i.sku }),
      );
    case "count":
      return edit(
        info(i) +
          (i.erp
            ? notice(
                "金蝶余额 " +
                  fmt(i.erp.stock) +
                  " · " +
                  beijing(i.erp.asOf) +
                  "，请核对实物后填写。",
              )
            : "") +
          number("核实后的实际数量", "stock", i.stock, 0) +
          ref(),
        (a) => ({ ...a, site: i.site, sku: i.sku }),
      );
    case "bom":
      return edit(
        info(i) +
          '<label>同仓物料，每行填写「内部编码,单件用量」<textarea name="bom" rows="6">' +
          esc(i.bom.map((m) => m.sku + "," + m.rate).join("\n")) +
          "</textarea></label>" +
          notice("保存将替换当前清单，影响全部未完成计划。留空将清除用料。"),
        (a) => ({
          site: i.site,
          sku: i.sku,
          bom: a.bom.trim()
            ? a.bom
                .trim()
                .split(/\r?\n/)
                .map((line) => {
                  const [sku, n, ...extra] = line.split(/[,，]/);
                  if (extra.length) throw Error("请检查格式");
                  return { sku: sku.trim(), rate: Number(n) };
                })
            : [],
        }),
      );
  }
}
const beijing = (time) =>
  new Date(time).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });
const stockCols = ["工厂及仓库名称", "内部物料编码", "金蝶余额"];
function lotDetails(i) {
  if (!i.erp?.lots) return "";
  return (
    detail(
      ["库存组织", i.org],
      ["金蝶可用量", fmt(i.erp.available) + " " + i.unit],
    ) +
    "<h3>金蝶明细 · " +
    i.erp.lots.length +
    ' 行</h3><div class="scroll lots">' +
    i.erp.lots
      .map((l) =>
        detail(
          ["批号", l.batch || "—"],
          ["规格", l.spec || "—"],
          ["货主 · " + esc(l.kind), l.owner + " " + l.ownerName],
          ["库存状态", l.status],
          [
            "库存量 / 可用量",
            fmt(l.stock) + " / " + fmt(l.available) + " " + i.unit,
          ],
        ),
      )
      .join("") +
    "</div>"
  );
}
function instantImport() {
  show(
    "导入金蝶即时库存",
    notice(
      "直接选择金蝶导出的单工作表 .xlsx。" +
        (site ? "仅更新 " + esc(site) : "导入全部仓库") +
        "。同仓同编码汇总，保留批次和货主。" +
        (allow("item") ? "新物料建档后待核实。" : "仅可更新已建档物料。"),
    ) +
      field("金蝶即时库存 Excel", "file", "file", "", 'accept=".xlsx"') +
      field(
        "快照时间（北京时间，可根据文件名自动填写）",
        "at",
        "datetime-local",
        "",
        "step=1",
      ),
    async ({ file, at }) => {
      if (file.size > 5000000)
        throw Error("请选用 5 MB 以内的金蝶即时库存文件");
      const data = await file.arrayBuffer();
      if ((await readSheetNames(data)).length !== 1)
        throw Error("请使用只含一张即时库存表的文件");
      const sheet = await readXlsxFile(data);
      const action = {
        type: "instant",
        sheet,
        warehouse: site,
        asOf: Date.parse(at + "+08:00"),
      };
      if (JSON.stringify(action).length > 1499900)
        throw Error("文件过大，请从金蝶按仓库分别导出");
      const { rows, count, summary, waste, customers, sites } = instantPreview(
        s,
        action,
        s.user.role,
      );
      const added = rows.filter((g) => !g.current).length,
        changed = rows.filter((g) => g.changed).length;
      if (!changed) throw Error("该快照已导入，无需重复提交");
      show(
        "核对即时库存",
        detail(
          ["快照时间", beijing(action.asOf)],
          [
            "仓库 / 明细 / 汇总",
            sites + " 仓 · " + count + " 行 · " + rows.length + " 项",
          ],
          ["新增档案 / 更新余额", added + " / " + (changed - added)],
          ["原表合计", summary ? "库存量与可用量均核对一致" : "无合计行"],
        ) +
          notice(
            "含废品 " +
              waste +
              " 行、客户货物 " +
              customers +
              " 行。金蝶可用量按原表显示。只更新金蝶快照，未列出的物料保留原值。新增档案台账初始为 0，核实前不参与分配。",
          ) +
          '<div class="scroll"><table><thead><tr><th>仓库 / 物料</th><th>库存量</th><th>可用量</th><th>单位</th></tr></thead><tbody>' +
          rows
            .map(
              (g) =>
                "<tr><td>" +
                esc(g.site) +
                " · " +
                esc(g.name) +
                "<br>" +
                esc(g.sku) +
                (g.current ? "" : " 新增") +
                "</td><td>" +
                fmt(g.stock) +
                "</td><td>" +
                fmt(g.available) +
                "</td><td>" +
                esc(g.unit) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>",
        () => sync(action),
        "确认导入 " + changed + " 项",
      );
    },
    "预览金蝶库存",
  );
  modal.querySelector("[name=file]").onchange = (e) => {
    modal.querySelector("[name=at]").value = exportTime(
      e.target.files[0]?.name || "",
    );
  };
}

function inventoryStatus() {
  const covered = items.filter((i) => i.erp);
  const differences = covered.filter(
    (i) => i.verified && i.erp.stock !== i.stock,
  ).length;
  const last = s.lastPull;
  return (
    '<section class="box erp"><div class="between"><div class="row"><h2>金蝶库存</h2>' +
    (s.autoSync
      ? tag(
          last?.error ? "同步失败" : last ? "定时同步已开启" : "等待首次同步",
          last?.error ? "red" : "green",
        )
      : tag("自动同步未启用", "orange")) +
    "</div>" +
    (allow("inventory")
      ? '<div class="row">' +
        btn("金蝶余额 CSV", "stockImport", "", Upload) +
        btn("导入金蝶 Excel", "instant", "primary", Upload) +
        "</div>"
      : "") +
    "</div><p>" +
    "已有余额 " +
    covered.length +
    " / " +
    items.length +
    " 项 · 待核实 " +
    covered.filter((i) => !i.verified).length +
    " 项 · 差异 " +
    differences +
    " 项 · 仅比较已核实台账，差额为金蝶余额减台账数量。" +
    (last
      ? "<br>最近拉取 " +
        beijing(last.time) +
        " · " +
        (last.error
          ? esc(last.error)
          : last.count + " 行，快照时间 " + beijing(last.asOf))
      : "") +
    "</p></section>"
  );
}
function importStock() {
  const modes =
    (allow("item") ? opt("new", "仅新增档案，待核实", "new") : "") +
    (allow("count")
      ? opt(
          "verified",
          allow("item")
            ? "已核实实物，新增或更新库存"
            : "已核实实物，更新已有库存",
          "",
        )
      : "");
  show(
    "导入库存",
    btn("下载库存模板", "ledgerTemplate", "", Download) +
      notice(
        "请替换示例行，另存为 CSV UTF-8。每批最多 500 行，数量填实际总数。按仓库和编码匹配，未列出的物料不变。" +
          (site ? "<br>当前仅导入 " + esc(site) : ""),
      ) +
      field("库存文件", "file", "file", "", 'accept=".csv"') +
      select("导入方式", "mode", modes) +
      ref(),
    async ({ file, mode, ref }) => {
      const rows = parseStock(await file.text(), site);
      const action = {
        type: "importStock",
        rows,
        verified: mode === "verified",
        ref,
      };
      const preview = previewStock(s, action, s.user.role);
      const added = preview.filter((r) => !r.current).length;
      const unchanged = preview.filter(
        (r) => r.current?.stock === r.stock && r.current.verified,
      ).length;
      if (unchanged === rows.length)
        throw Error("全部数量和核实状态均与台账一致，无需导入");
      show(
        "确认库存变更",
        detail(
          [
            "新增 / 更新 / 不变",
            added +
              " / " +
              (rows.length - added - unchanged) +
              " / " +
              unchanged,
          ],
          ["依据", ref],
        ) +
          notice(
            action.verified
              ? "确认后将以导入值替换对应台账数量，标记为已核实，并重新计算交付和生产分配。"
              : "新增物料待核实，暂不参与计划分配。",
          ) +
          '<div class="scroll"><table><thead><tr><th>仓库 / 物料</th><th>原数量</th><th>导入数量</th></tr></thead><tbody>' +
          preview
            .map(
              ({ current, site, sku, name, stock }) =>
                "<tr><td>" +
                esc(site) +
                "<br>" +
                esc(sku + " · " + name) +
                "</td><td>" +
                (current
                  ? fmt(current.stock) + (current.verified ? "" : " 待核实")
                  : tag("新增")) +
                "</td><td>" +
                fmt(stock) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>",
        () => sync(action),
        "确认导入",
      );
    },
    "预览库存变更",
  );
}
function stockImport() {
  show(
    "导入金蝶余额",
    btn("下载 CSV 模板", "stockTemplate", "", Download) +
      notice(
        "按模板整理金蝶导出的 UTF-8 CSV，每批最多 500 行。按仓库和编码匹配已建档物料，余额填非负整数。未列出的物料保持原值。",
      ) +
      field("金蝶快照时间（北京时间）", "at", "datetime-local", "", "step=1") +
      field("库存文件", "file", "file", "", 'accept=".csv"'),
    async ({ file, at }) => {
      const parsed = Papa.parse(await file.text(), {
        skipEmptyLines: "greedy",
        delimiter: ",",
      });
      if (
        parsed.errors.length ||
        JSON.stringify(parsed.data.shift()) !== JSON.stringify(stockCols)
      )
        throw Error("请按库存模板填写");
      const rows = parsed.data.map(([siteName, sku, n, ...extra], index) => {
        if (extra.length || !/^\d+$/.test(n?.trim() || ""))
          throw Error("请检查第 " + (index + 2) + " 行的余额和列数");
        if (site && site !== siteName.trim())
          throw Error("文件包含其他仓库，请切换到全部仓库再导入");
        return { site: siteName, sku, stock: Number(n) };
      });
      const action = {
        type: "inventory",
        rows,
        asOf: Date.parse(at + "+08:00"),
      };
      const preview = inventoryPreview(s, action);
      show(
        "核对金蝶余额 · " + rows.length + " 行",
        notice(beijing(action.asOf) + " · 仅更新金蝶余额，不影响计划分配。") +
          '<div class="scroll"><table><thead><tr><th>仓库 / 编码</th><th>台账</th><th>金蝶</th><th>差额</th></tr></thead><tbody>' +
          preview
            .map(
              ({ i, stock }) =>
                "<tr><td>" +
                esc(i.site) +
                "<br>" +
                esc(i.sku) +
                "</td><td>" +
                fmt(i.stock) +
                "</td><td>" +
                fmt(stock) +
                "</td><td>" +
                fmt(stock - i.stock) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>",
        () => sync(action),
        "确认导入",
      );
    },
    "预览差异",
  );
}
const cols = ["需求编号", "类型", "客户", "客户件号", "数量", "日期", "负责人"];
function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-a]"),
    aside = $("aside");
  if (aside.classList.contains("open")) aside.classList.remove("open");
  if (!el) return;
  const [t, ...rest] = el.dataset.a.split(":"),
    id = rest.join(":");
  switch (t) {
    case "activate":
    case "login":
      login(t === "activate");
      break;
    case "menu":
      aside.classList.add("open");
      break;
    case "close":
      if (s) modal.close();
      break;
    case "go":
      go(id);
      break;
    case "reload":
      sync().catch((e) => {
        if (s) toast(e.message);
        else
          show(
            "服务配置或连接异常",
            notice(esc(e.message)) + btn("重试", "reload"),
          );
      });
      break;
    case "exit":
      fetch("/api/logout", {
        method: "POST",
        headers: { Authorization: authorization() },
        keepalive: true,
      }).catch(() => {});
      sessionStorage.removeItem(sessionKey);
      location.reload();
      break;
    case "export":
      download("Ways-" + day() + ".json", JSON.stringify(s, null, 2));
      break;
    case "importStock":
      importStock();
      break;
    case "ledgerTemplate":
      download("库存导入模板.csv", stockTemplate);
      break;
    case "instant":
      instantImport();
      break;
    case "stockImport":
      stockImport();
      break;
    case "stockTemplate":
      download(
        "金蝶余额模板.csv",
        "\uFEFF" + Papa.unparse([stockCols, ["一厂 · 主仓", "AF-3101", 520]]),
      );
      break;
    case "template":
      download(
        "需求模板.csv",
        "\uFEFF" +
          Papa.unparse([
            cols,
            ["PO-001-01", kinds[0], "示例客户", "OEM001", 200, day(), "李明"],
          ]),
      );
      break;
    case "import":
      show(
        "批量导入需求",
        btn("下载 CSV 模板", "template") +
          notice(
            "UTF-8 编码，支持 " +
              kinds.join("、") +
              "。重复编号将拒绝整批导入。",
          ) +
          field("选择 CSV", "file", "file", "", 'accept=".csv"'),
        async (a) => {
          const result = Papa.parse(await a.file.text(), {
            skipEmptyLines: "greedy",
          });
          if (
            result.errors.length ||
            result.data.shift()?.join() !== cols.join()
          )
            throw Error("请按模板填写");
          await sync({
            type: "order",
            rows: result.data.map(
              ([id, kind, customer, part, n, period, owner]) => ({
                id,
                kind,
                customer,
                part,
                qty: Number(n),
                period,
                owner,
              }),
            ),
          });
        },
        "确认导入",
      );
      break;
    default:
      command(t, id);
  }
});
sync().catch((e) =>
  show("服务配置或连接异常", notice(esc(e.message)) + btn("重试", "reload")),
);
