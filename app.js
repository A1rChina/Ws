import readXlsxFile, { readSheetNames } from "read-excel-file";
import { instantPreview, exportTime } from "./instant.mjs";
import {
  Search,
  Moon,
  Sun,
  PanelLeft,
  Rows2,
  Rows3,
  ChevronLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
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
  LogOut,
  Download,
  ScanLine,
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
const icon = ([name, attrs, children], n = 18) =>
  createElement([
    name,
    {
      ...attrs,
      width: n,
      height: n,
      "aria-hidden": "true",
      "stroke-width": 1.5,
    },
    children,
  ]).outerHTML;
const btn = (t, a, c = "", i) => {
  const ghost =
    c.includes("flat") ||
    [
      "active",
      "lookup",
      "risk",
      "result",
      "breakdown",
      "chartToggle",
      "urgent",
      "selected",
    ].includes(c) ||
    /^(go|range|riskGroup|queue|export):?/.test(a);
  const variant = c === "primary" ? "primary" : ghost ? "ghost" : "secondary";
  return `<button type="button" data-a="${esc(a)}" class="tone-btn ${c}" data-variant="${variant}">${i ? icon(i, 17) : ""}${t}</button>`;
};
const tag = (t, c = "purple") =>
  `<span class="tone-badge tag ${c}" data-tone="${c === "red" ? "destructive" : c === "orange" ? "warning" : "neutral"}">${t}</span>`;
const root = document.documentElement;
const systemDark = matchMedia("(prefers-color-scheme: dark)");
function setting(key, fallback) {
  try {
    return localStorage.getItem("ways-" + key) || fallback;
  } catch {
    return fallback;
  }
}
function setView(key, value) {
  root.dataset[key] = value;
  try {
    localStorage.setItem("ways-" + key, value);
  } catch {}
}
root.dataset.theme = setting("theme", systemDark.matches ? "dark" : "light");
root.dataset.toneDensity = setting("toneDensity", "default");
root.dataset.rail = setting("rail", "wide");
systemDark.addEventListener("change", () => {
  if (!setting("theme", "")) {
    root.dataset.theme = systemDark.matches ? "dark" : "light";
    if (s) updateControls();
  }
});
function updateControls() {
  const dark = root.dataset.theme === "dark",
    compact = root.dataset.toneDensity === "compact";
  for (const [name, label, glyph] of [
    ["theme", dark ? "切换浅色模式" : "切换深色模式", dark ? Sun : Moon],
    [
      "density",
      compact ? "使用标准间距" : "使用紧凑间距",
      compact ? Rows2 : Rows3,
    ],
    ["rail", root.dataset.rail === "wide" ? "收起侧栏" : "展开侧栏", PanelLeft],
  ]) {
    const control = $('header [data-a="' + name + '"]');
    if (!control) continue;
    control.title = label;
    control.setAttribute("aria-label", label);
    control.innerHTML = icon(glyph, 18);
  }
}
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
  count: "更新库存",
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
const trail = [];
function show(title, html, submit, label = "保存") {
  if (modal.open && s)
    trail.push({
      nodes: [...modal.childNodes],
      finder: modal.classList.contains("finder"),
      scroll: modal.scrollTop,
      focus: document.activeElement,
    });
  else trail.length = 0;
  modal.classList.toggle("login", !s);
  modal.classList.toggle("finder", s && html.includes('id="query"'));
  modal.innerHTML =
    '<div class="between panelTop">' +
    (!s ? document.querySelector(".brand").outerHTML : "") +
    (trail.length ? btn(icon(ChevronLeft, 16) + "返回", "back", "flat") : "") +
    '<h2 id="modalTitle">' +
    title +
    "</h2>" +
    (s ? btn(icon(X) + '<span class="sr">关闭</span>', "close", "flat") : "") +
    "</div>" +
    (submit
      ? "<form>" +
        html +
        '<div role="alert" class="error tone-field-error"></div><button class="primary tone-btn" data-variant="primary">' +
        label +
        "</button></form>"
      : '<div class="stack">' + html + "</div>");
  if (modal.querySelector("#itemFilter")) setupItemFilter();
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  if (submit) modal.querySelector("input,select,textarea")?.focus();
  else if (s)
    modal.querySelector("[data-a=close]")?.focus({ preventScroll: true });
  if (submit)
    $("form").onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const form = e.target;
      const data = Object.fromEntries(new FormData(form));
      for (const input of form.querySelectorAll("[type=number]"))
        data[input.name] = input.valueAsNumber;
      const save = form.querySelector(".primary");
      save.disabled = true;
      save.textContent = s ? "正在保存…" : "正在登录…";
      try {
        await submit(data);
      } catch (err) {
        if ($(".error")) $(".error").textContent = err.message;
        else toast(err.message);
      } finally {
        save.disabled = false;
        save.textContent = label;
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
        : ["ship", "receive", "finish"].includes(a.type)
          ? a.id +
            " · " +
            { ship: "已发货", receive: "已签收", finish: "已完工" }[a.type] +
            " " +
            fmt(a.qty) +
            " 件"
          : types[a.type] + "已保存",
    );
}
function login(activate = false) {
  for (const selector of ["article", "header", "nav", "#quick", "#side"])
    $(selector).replaceChildren();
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
  if (!s || busy) e.preventDefault();
};
modal.addEventListener("click", (event) => {
  if (event.target !== modal || !s || busy || modal.querySelector("form"))
    return;
  const bounds = modal.getBoundingClientRect();
  if (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  )
    modal.close();
});
const badge = (i, c, n = 21) =>
  '<div class="badge ' + c + '">' + icon(i, n) + "</div>";
const go = (p, f = "") => {
  page = +p;
  filter = f;
  periodMode = "";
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
  const activeSite = page === 0 ? "" : site;
  const match = (r) => !activeSite || r.site === activeSite;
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
      "生产物料不足",
      m.p.id + " · " + m.material.name + " 缺 " + fmt(m.gap) + " 件",
      "production:" + m.p.id,
    );
  for (const p of plans.filter(
    (p) => p.left && (!p.parts.length || p.due < day()),
  ))
    risk(
      "red",
      ShieldAlert,
      !p.parts.length ? "未维护 BOM" : "生产计划延期",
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
  if (!activeSite)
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
  $("nav .active").setAttribute("aria-current", "page");
  $("#quick").innerHTML = btn(
    icon(Search, 16) +
      "<span>全局搜索</span><kbd class='tone-kbd'>" +
      (/Mac/.test(navigator.platform) ? "⌘ K" : "Ctrl K") +
      "</kbd>",
    "lookup",
    "lookup",
  );
  $("#quick button").title = "全局搜索";
  $("#quick button").setAttribute("aria-label", "全局搜索");
  document
    .querySelectorAll("nav button")
    .forEach((button, i) => (button.title = pages[i]));
  $("#side").innerHTML =
    btn("导出当前数据", "export", "", Download) +
    '<div class="tone-card box"><div class="row">' +
    icon(ScanLine) +
    " " +
    (s.demo ? "演示空间" : "公司空间") +
    "</div><p>" +
    (offline ? "本机数据 · 离线演示" : s.demo ? "本地演示" : "独立台账") +
    "</p></div>";
  $("#side button").title = "导出当前数据";
  $("header").innerHTML =
    btn(icon(Menu), "menu", "mob flat") +
    btn("", "rail", "flat collapse") +
    '<span class="crumb">供应链协同 ' +
    icon(ChevronRight, 14) +
    "</span><b>" +
    pages[page] +
    "</b>" +
    btn(icon(Search), "lookup", "mob flat") +
    '<div class="user"><span class="row">' +
    icon(CalendarDays, 16) +
    day().replaceAll("-", " / ") +
    "</span>" +
    btn("", "density", "flat density") +
    btn("", "theme", "flat") +
    btn(icon(RefreshCw, 17), "reload", "flat") +
    btn(icon(Bell, 19), "go:6", "flat " + (risks.length ? "bell" : "")) +
    '<span class="avatar">' +
    esc(s.user.name[0]) +
    "</span><b>" +
    esc(s.user.name) +
    "</b>" +
    (!s.demo ? btn(icon(LogOut), "exit", "flat") : "") +
    "</div>";
  updateControls();
  const pick =
    '<select class="tone-input" id="site" aria-label="选择仓库">' +
    opt("", "全部仓库", site) +
    [...new Set(s.items.map((i) => i.site))]
      .map((v) => opt(v, v, site))
      .join("") +
    "</select>";
  $("article").innerHTML =
    '<div class="between title"><div><h1>' +
    ["运营工作台", ...pages.slice(1)][page] +
    "</h1><p>" +
    [
      "今日应到 " +
        batches.filter((b) => b.when.startsWith(day()) && b.received < b.qty)
          .length +
        " 批，另有 " +
        batches.filter((b) => b.late && !b.when.startsWith(day())).length +
        " 批往期交付逾期",
      "各类需求独立登记，仅正式订单参与分批交付",
      "按主机厂要求到货时间排序 · 北京时间",
      "按完工日期优先分配物料，支持半成品与备货计划",
      "按单层 BOM 汇总，按同仓剩余库存计算齐套数量",
      "同仓台账数量直接参与交付分配和生产齐套计算",
      "按交付、生产、库存和订单逐项核查",
      "记录各岗位提交的业务变更",
    ][page] +
    '</p></div><div class="row">' +
    (!page
      ? btn(
          icon(ChartNoAxesCombined, 16) +
            (chartsVisible() ? "收起图表" : "展开图表") +
            icon(chartsVisible() ? ChevronUp : ChevronDown, 14),
          "charts",
          "chartToggle",
        )
      : "") +
    (![0, 1, 7].includes(page) ? pick : "") +
    (page === 1
      ? (allow("order") ? btn("导入 CSV", "import", "", Upload) : "") +
        act("order", "", "primary", "新增需求", Plus)
      : page === 3
        ? act("plan", "", "primary", "新增计划", Plus)
        : page === 5
          ? act("importStock", "", "primary", "导入库存", Upload) +
            act("item", "", "", "新增物料", Plus)
          : page === 2
            ? allow("batch")
              ? btn("从订单分批", "focus:1", "primary", Plus)
              : ""
            : "") +
    '</div></div><div id="body"></div>';
  $("#body").innerHTML =
    page === 0 ? home() : page === 6 ? riskList() : listing(page);
  for (const button of document.querySelectorAll(".tabs button,.switch button"))
    button.setAttribute("aria-pressed", button.classList.contains("selected"));
  $(".chartToggle")?.setAttribute("aria-expanded", chartsVisible());
  for (const [action, label] of Object.entries({
    menu: "打开菜单",
    reload: "刷新数据",
    "go:6": "异常中心",
    exit: "退出登录",
    lookup: "全局搜索",
  })) {
    const control = $('header [data-a="' + action + '"]');
    if (control) {
      control.title = label;
      control.setAttribute("aria-label", label);
    }
  }
  if ($("#mode")) {
    $("#mode").onchange = (e) => {
      periodMode = e.target.value;
      render();
      $("#mode")?.focus({ preventScroll: true });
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
      $("#site")?.focus({ preventScroll: true });
    };
  if ($("#search"))
    $("#search").oninput = (e) => {
      q = e.target.value;
      search();
    };
  search();
}
function search() {
  if (!$("#search")) return;
  let count = 0;
  for (const tr of document.querySelectorAll("article tbody tr")) {
    tr.hidden = !tr.textContent.toLowerCase().includes(q.trim().toLowerCase());
    if (!tr.hidden) count++;
  }
  $("#count").textContent = "共 " + count + " 条";
  $("#noResults").hidden = count > 0;
}
function lookup() {
  const records = [
    ...d.orders.map((o) => [
      "demand:" + o.id,
      "需求",
      o.id,
      o.customer,
      o.part,
      o.owner,
    ]),
    ...d.batches.map((b) => [
      "delivery:" + b.id,
      "交付",
      b.id,
      b.order.customer,
      b.item.name,
      b.site,
      b.po,
    ]),
    ...d.plans.map((p) => [
      "production:" + p.id,
      "生产",
      p.id,
      p.item.name,
      p.site,
      p.owner,
    ]),
    ...s.items.map((i, n) => ["stock:" + n, "库存", i.sku, i.name, i.site]),
  ];
  show(
    "全局搜索",
    '<input class="tone-input" type="search" id="query" placeholder="输入单号、客户、产品或物料名称" aria-label="搜索全部仓库"><div id="results"></div>',
  );
  const input = $("#query");
  input.focus();
  input.oninput = () => {
    const term = input.value.trim().toLowerCase();
    const matches = records.filter(([, ...fields]) =>
      fields.join(" ").toLowerCase().includes(term),
    );
    $("#results").innerHTML =
      "<small>全部仓库 · " +
      matches.length +
      " 条结果</small>" +
      matches
        .map(([action, kind, id, ...fields]) =>
          btn(
            tag(kind) +
              "<span><b>" +
              esc(id) +
              "</b><small>" +
              esc(fields.join(" · ")) +
              "</small></span>",
            action,
            "result",
          ),
        )
        .join("");
  };
  input.oninput();
  input.onkeydown = (e) => {
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      modal.close();
      return;
    }
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      $(".result")?.click();
    }
  };
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("aside").classList.remove("open");
  if (!s || modal.open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    lookup();
  }
  if (e.target.matches("tr[data-a]") && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    e.target.click();
  }
});
const groups = [
  ["delivery", "交付异常", "var(--tone-chart-4)"],
  ["production", "生产异常", "var(--tone-chart-3)"],
  ["demand", "订单待分批", "var(--tone-chart-1)"],
];
function riskBreakdown() {
  let offset = 0;
  const segments = [];
  const links = groups
    .map(([key, title, color]) => {
      const count = risks.filter((r) => r.a.startsWith(key + ":")).length;
      if (count) {
        const fraction = (count / risks.length) * 100;
        const gap = Math.min(1.3, fraction / 3);
        segments.push(
          `<circle cx="50" cy="50" r="42" pathLength="100" stroke="${color}" stroke-dasharray="${fraction - gap} 100" stroke-dashoffset="${-offset}" />`,
        );
        offset += fraction;
      }
      return btn(
        `<i style="background:${color}"></i>${title}<b>${count}</b>` +
          icon(ChevronRight, 14),
        "riskGroup:" + key,
        "breakdown",
      );
    })
    .join("");
  const late = batches.filter((b) => b.late);
  return `<section class="tone-card box summary"><div class="between"><h2>异常分布</h2>${btn("全部异常" + icon(ArrowRight, 15), "go:6", "flat")}</div>
 <div class="distribution"><button class="ring" data-a="go:6"><svg viewBox="0 0 100 100" fill="none" stroke-width="12"><circle cx="50" cy="50" r="42" stroke="var(--tone-bg-subtle)"/>${segments.join("")}</svg><b>${risks.length}</b><small>待处理</small></button><div>${links}</div></div>
 ${late.length ? btn(icon(Clock3, 17) + late.length + " 批收货逾期，优先跟进" + icon(ArrowRight, 16), "riskGroup:late", "urgent") : '<div class="clear">当前无逾期交付</div>'}</section>`;
}
function riskList() {
  const tabs = [["", "全部"], ["late", "收货逾期"], ...groups];
  const selected = risks.filter(
    (r) =>
      !filter ||
      (filter === "late"
        ? r.title === "客户收货逾期"
        : r.a.startsWith(filter + ":")),
  );
  return (
    '<section class="tone-card box"><div class="tabs">' +
    tabs
      .map(([key, label]) =>
        btn(label, "riskGroup:" + key, filter === key ? "selected" : ""),
      )
      .join("") +
    "</div>" +
    (selected
      .map((r) =>
        btn(
          badge(r.i, r.c, 18) +
            "<span><b>" +
            r.title +
            "</b><small>" +
            esc(r.detail) +
            "</small></span>" +
            icon(ChevronRight, 16),
          r.a,
          "risk",
        ),
      )
      .join("") || '<div class="empty">当前分类暂无异常</div>') +
    "</section>"
  );
}
function curve(data, index, step, color) {
  const points = data.map((row, i) => [
    (600 * (i + 0.5)) / range,
    160 - (row[index] * 40) / step,
  ]);
  let path = "M" + points[0];
  points.slice(1).forEach(([x, y], i) => {
    const [px, py] = points[i],
      mid = (x + px) / 2;
    path += " C" + mid + "," + py + " " + mid + "," + y + " " + x + "," + y;
  });
  return `<defs><linearGradient id="fade${index}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs>
 <path d="${path} V160 H${points[0][0]}Z" fill="url(#fade${index})"/>
 <path d="${path}" fill="none" stroke="${color}" stroke-width="2.6" vector-effect="non-scaling-stroke"/>`;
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
  const peak = Math.max(4, ...data.map((a) => a[1]));
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.ceil(peak / 4 / unit) * unit;
  return `<section class="tone-card box plot"><div class="between"><h2>交付趋势</h2>
  <div class="switch">${[7, 14].map((n) => btn("未来 " + n + " 天", "range:" + n, n === range ? "selected" : "")).join("")}</div></div>
  <div class="legend"><span><i></i>计划交付</span><span><i></i>已发货</span><span>单位 / 件</span></div>
  <div class="chart days${range}">${[0, 1, 2, 3, 4].map((n) => `<div class="line" style="bottom:${25 * n}%"><span>${fmt(n * step)}</span></div>`).join("")}
  <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">${curve(data, 1, step, "var(--tone-chart-1)")}${curve(data, 2, step, "var(--tone-chart-5)")}</svg>
  ${data
    .map(
      (
        [dt, a, b],
        i,
      ) => `<button class="column" data-a="day:${dt}" aria-label="${dt} 计划 ${a} 件 已发 ${b} 件，查看交付计划">
  <i style="bottom:${(a * 25) / step}%"></i><i style="bottom:${(b * 25) / step}%"></i>
  <span>${i === 0 ? "今天" : dt.slice(5).replace("-", "/")}</span>
  <strong class="${i < range / 3 ? "start" : i >= (range * 2) / 3 ? "end" : ""}">${dt}<br>计划 ${fmt(a)} 件<br>已发 ${fmt(b)} 件</strong></button>`,
    )
    .join("")}</div></section>`;
}
let queue = "";
const mobileView = matchMedia("(max-width:760px)");
const chartKey = () =>
  mobileView.matches ? "ways-mobile-charts" : "ways-desktop-charts";
const preferences = {};
function chartsVisible() {
  const key = chartKey();
  try {
    preferences[key] ??= localStorage.getItem(key);
  } catch {}
  return preferences[key] == null
    ? !mobileView.matches
    : preferences[key] === "show";
}
mobileView.addEventListener("change", () => {
  if (s && !page && !modal.open) render();
});

modal.addEventListener("close", () => {
  if (!modal.open) trail.length = 0;
  if (s && !page && Boolean($(".plot")) !== chartsVisible()) render();
});

const queues = [
  ["", "全部待交付", (b) => b.received < b.qty],
  ["late", "已逾期", (b) => b.late],
  ["ship", "可发货", (b) => b.ready > 0],
  ["receive", "待签收", (b) => b.sent > b.received],
];
function home() {
  const open = batches.filter((b) => b.received < b.qty),
    running = plans.filter((p) => p.left),
    lacking = parts.filter((m) => m.gap);
  const shortages = open.filter((b) => b.gap > 0);
  const cards = [
    [
      "待交付批次",
      open.length,
      "批",
      "今日到货",
      open.filter((b) => b.when.startsWith(day())).length,
      "blue",
      2,
    ],
    [
      "未完生产计划",
      running.length,
      "单",
      "已齐套",
      running.filter((p) => p.ready === p.left).length,
      "purple",
      3,
    ],
    [
      "缺料明细",
      lacking.length,
      "项",
      "超 90 天物料",
      lacking.filter((m) => m.material.lead > 90).length,
      "orange",
      4,
    ],
    [
      "交付缺口",
      shortages.length,
      "批",
      "已逾期",
      shortages.filter((b) => b.late).length,
      "red",
      2,
      "gap",
    ],
  ];
  return (
    '<section class="grid">' +
    cards
      .map(
        ([title, n, unit, label, v, c, p, mode = "focus"]) =>
          `<button class="tone-card stat" data-interactive="true" data-a="${mode}:${p}"><span class="statTitle">${badge(mode === "gap" ? PackageOpen : icons[p], c, 18)}${title}${icon(ArrowUpRight, 16)}</span><span class="num">${fmt(n)}<small>${unit}</small></span><small>${label} <b>${v}</b> ${unit}</small></button>`,
      )
      .join("") +
    "</section>" +
    (chartsVisible()
      ? '<div class="middle">' + chart() + riskBreakdown() + "</div>"
      : "") +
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
  const focusLabel = [
    "",
    "待分批",
    filter === "gap" ? "交付缺口" : "待交付",
    "未完工",
    "仅缺料",
  ][p];
  if (p === 1) {
    heads = "需求编号 类型 客户 客户件号 需求日期 数量 未分批 交付负责人";
    rows = orders
      .filter((o) => !filter || (o.kind === kinds[0] && o.balance))
      .map((o) => [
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
    const gapView = !short && filter === "gap";
    heads = "交付批次 客户与产品 要求到货 已发/计划 可发量 签收进度 状态 操作";
    if (gapView) heads = heads.replace("签收进度", "缺口");
    rows = (
      short
        ? batches.filter(queues.find(([key]) => key === queue)[2])
        : batches.filter((b) =>
            filter === "gap" ? b.gap > 0 : !filter || b.received < b.qty,
          )
    ).map((b) => [
      "delivery:" + b.id,
      esc(b.id),
      esc(b.order.customer) + "<small>" + esc(b.item.name) + "</small>",
      when(b).slice(5),
      fmt(b.sent) + " / " + fmt(b.qty),
      fmt(b.ready),
      gapView ? tag(fmt(b.gap), "red") : progress(b.received, b.qty),
      status(b),
      '<div class="actions">' +
        (b.ready ? act("ship", b.id, "flat", "发货") : "") +
        (b.sent > b.received ? act("receive", b.id, "flat", "签收") : "") +
        btn("详情", "delivery:" + b.id, "flat") +
        "</div>",
    ]);
  } else if (p === 3) {
    heads = "计划单号 仓库 产品 计划完工 数量 完工进度 齐套可做 负责人";
    rows = plans
      .filter((p) => !filter || p.left)
      .map((p) => [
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
      .filter((m) => !filter || m.gap)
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
      "物料编码 物料名称 仓库 单位 台账数量 金蝶余额 金蝶可用量 差额 未分配 采购周期 BOM";
    rows = items.map((i) => [
      "stock:" + s.items.indexOf(i),
      esc(i.sku),
      esc(i.name),
      esc(i.site),
      esc(i.unit || "—"),
      fmt(i.stock),
      i.erp ? fmt(i.erp.stock) : "—",
      i.erp?.available != null ? fmt(i.erp.available) : "—",
      i.erp
        ? tag(
            fmt(i.erp.stock - i.stock),
            i.erp.stock === i.stock ? "green" : "orange",
          )
        : "—",
      fmt(d.available.get(key(i.site, i.sku))),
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
    '<section class="tone-card box table"><div class="between bar"><h2>' +
    (short
      ? "交付跟进"
      : pages[p] + ' <small id="count" aria-live="polite"></small>') +
    "</h2>" +
    (short
      ? btn("查看全部 " + icon(ArrowRight, 15), "go:2", "flat")
      : '<div class="row">' +
        (focusLabel
          ? btn(
              focusLabel + (filter ? icon(X, 14) : ""),
              "toggle",
              filter ? "mini selected" : "mini",
            )
          : "") +
        (p <= 3
          ? '<select class="tone-input" id="mode" aria-label="日期范围">' +
            opt("", "全部日期", periodMode) +
            ["日", "周", "月"]
              .map((v) => opt(v, "按" + v, periodMode))
              .join("") +
            '</select><input class="tone-input" type="date" id="date" value="' +
            periodDay +
            '" ' +
            (!periodMode ? "disabled" : "") +
            ">"
          : "") +
        '<input class="tone-input" id="search" type="search" aria-label="搜索当前列表" placeholder="搜索当前列表" value="' +
        esc(q) +
        '"></div>') +
    "</div>" +
    (short
      ? '<div class="tabs">' +
        queues
          .map(([key, label, test]) =>
            btn(
              label + " <b>" + batches.filter(test).length + "</b>",
              "queue:" + key,
              queue === key ? "selected" : "",
            ),
          )
          .join("") +
        "</div>"
      : "") +
    '<div class="scroll"><table><thead><tr>' +
    heads
      .split(" ")
      .map((h) => "<th>" + h + "</th>")
      .join("") +
    "<th></th></tr></thead><tbody>" +
    rows
      .map(
        ([a, ...cells]) =>
          "<tr " +
          (a ? 'tabindex="0" data-a="' + esc(a) + '"' : "") +
          ">" +
          cells
            .map(
              (v, i) =>
                '<td data-label="' + heads.split(" ")[i] + '">' + v + "</td>",
            )
            .join("") +
          "<td>" +
          (a && p !== 2 ? icon(ChevronRight, 15) : "") +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table>" +
    (short
      ? rows.length
        ? ""
        : '<div class="empty">当前分类暂无批次</div>'
      : '<div id="noResults" class="empty">暂无匹配记录' +
        btn("重置筛选", "reset", "flat") +
        "</div>") +
    "</div></section>"
  );
}
const field = (t, n, type = "text", v = "", extra = "") =>
  '<label class="tone-field">' +
  t +
  '<input class="tone-input" required name="' +
  n +
  '" type="' +
  type +
  '" value="' +
  esc(v) +
  '" ' +
  extra +
  "></label>";
const select = (t, n, opts) =>
  '<label class="tone-field">' +
  t +
  '<select class="tone-input" required name="' +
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
const info = (i) =>
  "<div><h3>" +
  esc(i.name) +
  "</h3><p>" +
  esc(i.sku + " · " + i.site) +
  "</p></div>";
function setupItemFilter() {
  const input = $("#itemFilter");
  const picker = modal.querySelector("select[name=idx]");
  const items = Array.from(picker.options).slice(1);
  input.oninput = () => {
    const terms = input.value.trim().toLowerCase().split(/\s+/);
    const matches = items.filter((item) =>
      terms.every((term) => item.text.toLowerCase().includes(term)),
    );
    const value = picker.value;
    picker.replaceChildren(picker.options[0], ...matches);
    picker.value = matches.some((item) => item.value === value) ? value : "";
    picker.options[0].text = matches.length ? "请选择物料" : "没有匹配的物料";
    $("#matchCount").textContent = matches.length + " 项";
  };
  input.onkeydown = (event) => {
    if (event.isComposing || !["ArrowDown", "Enter"].includes(event.key)) return;
    event.preventDefault();
    picker.focus();
    picker.showPicker?.();
  };
}
const choose = () =>
  (s.items.length > 8
    ? '<label class="tone-field"><span class="between">筛选物料<small id="matchCount" role="status">' +
      s.items.length +
      ' 项</small></span><input class="tone-input" type="search" id="itemFilter" placeholder="仓库、内部编码或名称" autocomplete="off"></label>'
    : "") +
  select(
    "确认适用的仓库与内部编码",
    "idx",
    '<option value="" disabled selected>请选择物料</option>' +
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
    show(
      types[type],
      html,
      (a) => sync({ ...transform(a), type }),
      {
        ship: "确认发货",
        receive: "确认签收",
        finish: "确认完工",
        order: "保存需求",
        plan: "保存计划",
      }[type],
    );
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
        "交付批次 · " + esc(id),
        status(b) +
          info(b.item) +
          '<div class="steps">' +
          [
            ["计划", b.qty],
            ["已发货", b.sent],
            ["已签收", b.received],
          ]
            .map(
              ([name, value]) =>
                "<div>" + name + "<b>" + fmt(value) + "</b></div>",
            )
            .join("") +
          "</div>" +
          detail(
            ["订单行", b.po],
            ["客户", b.order.customer],
            ["收货点", b.dest],
            ["到货时间", when(b)],
            ["在途待签收", fmt(b.sent - b.received) + " 件"],
            ["可发 / 缺口", fmt(b.ready) + " / " + fmt(b.gap)],
          ) +
          (b.ready ? act("ship", id) : "") +
          (b.sent > b.received
            ? act(
                "receive",
                id,
                b.ready && allow("ship") ? "" : "primary",
                "登记签收",
              )
            : "") +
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
          (b && type !== "finish"
            ? esc(b.order.customer + " · " + b.item.name) + "<br>"
            : "") +
            esc(id) +
            " · " +
            (type === "finish"
              ? "试算将扣减 BOM 用料并增加成品。"
              : type === "ship"
                ? "登记发货将扣减协同库存。"
                : "按主机厂实际签收数量登记。") +
            "不会写入金蝶。",
        ) +
          field(
            "本次数量（最多 " + fmt(max) + " 件）",
            "qty",
            "number",
            max,
            'min="1" max="' + max + '"',
          ) +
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
          (p.parts
            .map((m) =>
              btn(
                esc(m.sku) + " · 需 " + m.need + " · 缺 " + m.gap,
                "stock:" + s.items.indexOf(m.material),
              ),
            )
            .join("") || notice("暂无 BOM，请由技术人员维护。")) +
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
          notice("保存后，台账数量将直接参与同仓库存分配。"),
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
                  "。",
              )
            : "") +
          number("新台账数量", "stock", i.stock, 0) +
          ref(),
        (a) => ({ ...a, site: i.site, sku: i.sku }),
      );
    case "bom":
      return edit(
        info(i) +
          '<label>同仓物料，每行填写「内部编码,单件用量」<textarea class="tone-textarea" name="bom" rows="6">' +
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
        (allow("item") ? "新物料台账初始为 0。" : "仅可更新已建档物料。"),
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
              " 行。金蝶可用量按原表显示。只更新金蝶快照，未列出的物料保留原值。新增档案台账初始为 0。",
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
  const differences = covered.filter((i) => i.erp.stock !== i.stock).length;
  const last = s.lastPull;
  return (
    '<section class="tone-card box erp"><div class="between"><div class="row"><h2>金蝶库存</h2>' +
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
    " 项 · 差异 " +
    differences +
    " 项 · 差额为金蝶余额减台账数量。" +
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
    (allow("item") ? opt("new", "仅新增档案", "new") : "") +
    (allow("count")
      ? opt(
          "updateExisting",
          allow("item") ? "新增或更新库存" : "更新已有库存",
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
        updateExisting: mode === "updateExisting",
        ref,
      };
      const preview = previewStock(s, action, s.user.role);
      const added = preview.filter((r) => !r.current).length;
      const unchanged = preview.filter(
        (r) => r.current?.stock === r.stock,
      ).length;
      if (unchanged === rows.length)
        throw Error("全部数量均与台账一致，无需导入");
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
            action.updateExisting
              ? "确认后将以导入值替换对应台账数量，并重新计算交付和生产分配。"
              : "新增台账数量将直接参与计划分配。",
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
                (current ? fmt(current.stock) : tag("新增")) +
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
  if (aside.classList.contains("open") && aside.offsetWidth) {
    aside.classList.remove("open");
    if (!aside.contains(e.target)) return;
  }
  if (!el || busy) return;
  const [t, ...rest] = el.dataset.a.split(":"),
    id = rest.join(":");
  switch (t) {
    case "theme":
      setView("theme", root.dataset.theme === "dark" ? "light" : "dark");
      updateControls();
      break;
    case "density":
      setView(
        "toneDensity",
        root.dataset.toneDensity === "compact" ? "default" : "compact",
      );
      updateControls();
      break;
    case "rail":
      setView("rail", root.dataset.rail === "wide" ? "narrow" : "wide");
      updateControls();
      break;
    case "charts": {
      const key = chartKey();
      preferences[key] = chartsVisible() ? "hide" : "show";
      try {
        localStorage.setItem(key, preferences[key]);
      } catch {}
      render();
      $(".chartToggle").focus({ preventScroll: true });
      break;
    }
    case "back": {
      const previous = trail.pop();
      modal.classList.toggle("finder", previous.finder);
      modal.replaceChildren(...previous.nodes);
      previous.focus?.focus();
      modal.scrollTop = previous.scroll;
      break;
    }
    case "riskGroup":
      go(6, id);
      break;
    case "queue": {
      queue = id;
      const table = $(".table");
      const top = table.getBoundingClientRect().top;
      table.outerHTML = listing(2, true);
      for (const button of document.querySelectorAll(".tabs button"))
        button.setAttribute(
          "aria-pressed",
          button.classList.contains("selected"),
        );
      const tab = $(".tabs .selected");
      tab.focus({ preventScroll: true });
      if (top < 0) $(".table").scrollIntoView({ block: "start" });
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
      break;
    }
    case "gap":
      go(2, "gap");
      break;
    case "focus":
      go(id, "pending");
      break;
    case "toggle":
      filter = filter ? "" : "pending";
      render();
      break;
    case "reset":
      site = "";
      go(page);
      break;
    case "lookup":
      lookup();
      break;
    case "range":
      range = +id;
      render();
      $(".switch .selected").focus({ preventScroll: true });
      break;
    case "day":
      periodDay = id;
      page = 2;
      periodMode = "日";
      filter = q = "";
      render();
      window.scrollTo(0, 0);
      break;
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
      if (id === "0") queue = "";
      go(id);
      break;
    case "reload":
      sync()
        .then(() => {
          if (s) toast("数据已刷新");
        })
        .catch((e) => {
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
