import { mountPlanProducts } from "./plan-products.mjs";
import { mountPackMaterials } from "./pack-materials-view.mjs";
import { mountProductBom } from "./product-bom-view.mjs";
import {
  buildProductBomCatalog,
  normalizeProductBomRow,
  sampleProductBom,
} from "./product-bom.mjs";
import { openMatrix } from "./matrix.mjs";
import readXlsxFile, { readSheetNames } from "read-excel-file";
import { instantPreview, exportTime } from "./instant.mjs";
import {
  warehouseStatus,
  warehouseRows,
  openWarehouseModal,
} from "./warehouse-ui.mjs";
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
  Building2,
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
  MapPin,
  Printer,
} from "lucide";
import Papa from "papaparse";
import { parseStock, stockTemplate } from "./stock-csv.mjs";
import {
  inventoryPreview,
  planCancellationTasks,
  previewStock,
  analyze,
  day,
  monthKey,
  isoWeekPeriod,
  parsePeriod,
  demandTier,
  sample,
  apply,
  kinds,
  demandSources,
  ensureWarehouseCollections,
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
    /^(go|range|riskGroup|queue|demandTab|demandView|whTab|navSub|navToggle|export):?/.test(a);
  const variant =
    c === "primary"
      ? "primary"
      : c === "danger"
        ? "destructive"
        : ghost
          ? "ghost"
          : "secondary";
  return `<button type="button" data-a="${esc(a)}" class="tone-btn ${c}" data-variant="${variant}">${i ? icon(i, 17) : ""}${t}</button>`;
};
const tag = (t, c = "purple") => {
  const tone =
    c === "red"
      ? "destructive"
      : c === "orange"
        ? "warning"
        : c === "green"
          ? "success"
          : c === "blue"
            ? "info"
            : c === "purple" || c === "ai"
              ? "ai"
              : "neutral";
  return `<span class="tone-badge tag ${c}" data-tone="${tone}">${t}</span>`;
};
const toneProgress = (pct, tone = "accent", label = "", inline = false) => {
  const v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  return `<div class="tone-progress${inline ? " tone-progress-inline" : ""}" data-tone="${tone}" role="progressbar" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="100"${label ? ` aria-label="${esc(label)}"` : ""}><div class="tone-progress-bar" style="width:${v}%"></div></div>`;
};
const setBtnLoading = (el, loading, label) => {
  if (!el) return;
  if (loading) {
    el.disabled = true;
    el.dataset.loading = "true";
    el.setAttribute("aria-busy", "true");
    el.innerHTML = `<span class="tone-btn-label">${esc(label)}</span><span class="tone-btn-spinner" aria-hidden="true"><span class="tone-spinner-ring" data-size="sm"></span></span>`;
  } else {
    el.disabled = false;
    delete el.dataset.loading;
    el.removeAttribute("aria-busy");
    el.textContent = label;
  }
};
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
  "仓储作业",
  "异常中心",
  "操作记录",
  "BOM 与配料",
];
const icons = [
  LayoutDashboard,
  ClipboardList,
  Truck,
  Factory,
  Boxes,
  Warehouse,
  MapPin,
  Bell,
  History,
  PackageOpen,
];
const types = {
  packaging: "维护统一 BOM",
  packMaterial: "维护包材数据库",
  order: "新增需求",
  reviseDemand: "变更需求",
  confirmDemand: "确认需求变更",
  offsetDemand: "需求冲抵",
  customerInfo: "维护客户信息",
  partMapping: "维护件号映射",
  batch: "拆分交付",
  reviseBatch: "调整交付批次",
  plan: "新增生产计划",
  revise: "调整生产计划",
  cancelPlan: "取消生产计划",
  item: "建立库存档案",
  lead: "调整采购周期",
  count: "更新库存",
  instant: "金蝶即时库存",
  inventory: "金蝶余额更新",
  importStock: "导入库存",
  ship: "登记发货",
  receive: "客户收货",
  finish: "完工入库",
  packIssue: "包装发料",
  bom: "维护 BOM",
  whLocation: "维护库位",
  whInbound: "入库上架",
  whOutbound: "出库拣货",
  whReturn: "生产退料",
  whIssueSplit: "核对余料归属",
  whMove: "库位移动",
  whPickCreate: "下发领料单",
  whPickDo: "领料拣料",
  whPickCancel: "取消领料单",
};
const offline = OFFLINE_DEMO,
  storageKey = "ways-demo-v3";
let periodMode = "",
  periodDay = day(),
  demandTab = "",
  demandView = "board",
  demandKind = "",
  demandProject = "",
  planView = "plans",
  planLayout = "table",
  planPackFilter = "",
  planMatrixSpan = "continuous",
  planMatrixFlashId = "",
  pendingMatrixUndo = null,
  activeMatrixPopoverCleanup = null,
  whTab = "",
  bomTab = "calc",
  activeBomCtrl = null,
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
const expandedNav = new Set();
const collapsedNav = new Set();
const isNavExpanded = (p) =>
  !collapsedNav.has(p) && (page === p || expandedNav.has(p));
const invState = {
  page: 1,
  pageSize: (() => {
    try {
      const n = Number(localStorage.getItem("ways-inv-page-size"));
      return [25, 50, 100, 200].includes(n) ? n : 50;
    } catch {
      return 50;
    }
  })(),
  sortBy: "absDiff",
  sortDir: "desc",
  chip: "all",
  q: "",
};
const itemIndexMap = new Map();
const csvCellSafe = (v) => {
  let str = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
  return /[",\n\r]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
};
const quantityFormat = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 4,
});
const fmt = (n) => quantityFormat.format(n);
const highlightMatch = (text, query) => {
  const safe = esc(text);
  const terms = String(query || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  if (!terms.length || !safe) return safe;
  const escaped = terms.map((t) =>
    esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  try {
    return safe.replace(
      new RegExp(`(${escaped.join("|")})`, "gi"),
      '<mark class="hl">$1</mark>',
    );
  } catch {
    return safe;
  }
};

const copyUnit = (val, displayHtml = null) => {
  const raw = String(val ?? "");
  if (!raw) return displayHtml ?? "—";
  return (
    `<span class="copy-unit">${displayHtml ?? `<span class="mono">${esc(raw)}</span>`}` +
    `<button type="button" class="copy-btn" data-copy="${esc(raw)}" title="复制 ${esc(raw)}" aria-label="复制 ${esc(raw)}">⧉</button></span>`
  );
};

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

document.addEventListener(
  "wheel",
  (e) => {
    const t = document.activeElement;
    if (t && t.tagName === "INPUT" && t.type === "number" && t === e.target) {
      t.blur();
    }
  },
  { passive: true },
);

document.addEventListener("click", (e) => {
  const cb = e.target.closest("[data-copy]");
  if (!cb) return;
  e.preventDefault();
  e.stopPropagation();
  const val = cb.dataset.copy;
  copyToClipboard(val).then((ok) => {
    if (!ok) return toast("复制失败，请手动选中复制", { type: "warn" });
    cb.classList.add("is-copied");
    const prev = cb.textContent;
    cb.textContent = "✓";
    setTimeout(() => {
      cb.classList.remove("is-copied");
      cb.textContent = prev || "⧉";
    }, 1200);
    toast(`已复制：${val}`, { type: "success", duration: 1800 });
  });
});

function toast(m, opts = {}) {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  const text = String(m || "");
  if (!text) return;
  const isErr = opts.type === "error" || /失败|错误|无效|拒绝|异常|无法/.test(text) && !opts.type;
  const type = opts.type || (isErr ? "error" : /已/.test(text) ? "success" : "info");
  const duration =
    opts.duration != null
      ? opts.duration
      : type === "error"
        ? 0
        : opts.actionLabel
          ? 5200
          : type === "warn"
            ? 4500
            : 2800;

  while (stack.children.length >= 3) stack.firstElementChild.remove();
  const item = document.createElement("div");
  item.className = `toast-item tone-toast-item is-${type}`;
  item.dataset.variant = type === "error" ? "error" : type === "warn" ? "warning" : type === "success" ? "success" : "neutral";
  const msgSpan = document.createElement("span");
  msgSpan.textContent = text;
  item.appendChild(msgSpan);

  const dismiss = () => {
    if (!item.isConnected) return;
    item.classList.add("is-leaving");
    item.dataset.state = "closed";
    setTimeout(() => item.remove(), 160);
  };

  if (opts.actionLabel && typeof opts.onAction === "function") {
    const ab = document.createElement("button");
    ab.type = "button";
    ab.className = "toast-action";
    ab.textContent = opts.actionLabel;
    ab.onclick = () => {
      opts.onAction();
      dismiss();
    };
    item.appendChild(ab);
  }
  if (duration === 0 || opts.closable) {
    const xb = document.createElement("button");
    xb.type = "button";
    xb.className = "toast-close";
    xb.setAttribute("aria-label", "关闭提示");
    xb.textContent = "×";
    xb.onclick = dismiss;
    item.appendChild(xb);
  }
  stack.appendChild(item);
  if (duration > 0) setTimeout(dismiss, duration);
}

let activeStickyCleanup = null;
function attachStickyHead(scrollWrap) {
  if (!scrollWrap) return;
  const table = scrollWrap.querySelector("table");
  const thead = table?.querySelector("thead");
  if (!table || !thead) return;
  const syncShadows = () => {
    const maxScroll = Math.max(0, scrollWrap.scrollWidth - scrollWrap.clientWidth);
    scrollWrap.classList.toggle("has-scroll-left", scrollWrap.scrollLeft > 2);
    scrollWrap.classList.toggle("has-scroll-right", scrollWrap.scrollLeft < maxScroll - 2);
  };
  scrollWrap.addEventListener("scroll", syncShadows, { passive: true });
  requestAnimationFrame(syncShadows);

  if (activeStickyCleanup) {
    activeStickyCleanup();
    activeStickyCleanup = null;
  }
  const cloneWrap = document.createElement("div");
  cloneWrap.className = "sticky-head-clone";
  cloneWrap.hidden = true;
  document.body.appendChild(cloneWrap);

  const updateClone = () => {
    if (!scrollWrap.isConnected || window.innerWidth <= 760) {
      cloneWrap.hidden = true;
      return;
    }
    const headerH = document.querySelector("header")?.getBoundingClientRect().height || 60;
    const tr = table.getBoundingClientRect();
    const sr = scrollWrap.getBoundingClientRect();
    if (tr.top < headerH && tr.bottom > headerH + 44 && sr.width > 0) {
      const ths = [...thead.querySelectorAll("th")];
      const cloneTable = document.createElement("table");
      cloneTable.className = table.className;
      cloneTable.style.width = table.getBoundingClientRect().width + "px";
      cloneTable.style.tableLayout = "fixed";
      const cg = document.createElement("colgroup");
      ths.forEach((th) => {
        const col = document.createElement("col");
        col.style.width = th.getBoundingClientRect().width + "px";
        cg.appendChild(col);
      });
      cloneTable.appendChild(cg);
      const cloneHead = thead.cloneNode(true);
      cloneHead.querySelectorAll("button").forEach((b, i) => {
        const orig = thead.querySelectorAll("button")[i];
        if (orig) b.onclick = () => orig.click();
      });
      cloneTable.appendChild(cloneHead);
      cloneWrap.innerHTML = "";
      cloneWrap.appendChild(cloneTable);
      cloneWrap.style.top = headerH + "px";
      cloneWrap.style.left = sr.left + "px";
      cloneWrap.style.width = sr.width + "px";
      cloneWrap.scrollLeft = scrollWrap.scrollLeft;
      cloneWrap.hidden = false;
    } else {
      cloneWrap.hidden = true;
    }
  };
  const onWinScroll = () => requestAnimationFrame(updateClone);
  const onWrapScroll = () => {
    if (!cloneWrap.hidden) cloneWrap.scrollLeft = scrollWrap.scrollLeft;
  };
  window.addEventListener("scroll", onWinScroll, { passive: true });
  window.addEventListener("resize", onWinScroll, { passive: true });
  scrollWrap.addEventListener("scroll", onWrapScroll, { passive: true });
  activeStickyCleanup = () => {
    window.removeEventListener("scroll", onWinScroll);
    window.removeEventListener("resize", onWinScroll);
    scrollWrap.removeEventListener("scroll", onWrapScroll);
    cloneWrap.remove();
  };
}

let returnContext = null;
function renderReturnBar() {
  if (!returnContext || returnContext.targetPage !== page) return "";
  return (
    `<div class="return-bar tone-banner" role="region" aria-label="返回来源">` +
    `<span>来自 <strong>${esc(returnContext.label)}</strong>${returnContext.detail ? " · " + esc(returnContext.detail) : ""}</span>` +
    `<button type="button" class="tone-btn" data-variant="secondary" data-a="returnBack">← 返回${esc(returnContext.label)}</button>` +
    `</div>`
  );
}

let syncSeq = 0;
const trail = [];
let modalDirtyCheck = null;
function requestModalClose() {
  if (!modal.open) return;
  if (typeof modalDirtyCheck === "function" && modalDirtyCheck()) {
    const bottom = modal.querySelector(".panelBottom");
    if (bottom && !bottom.querySelector(".dirty-bar")) {
      const bar = document.createElement("div");
      bar.className = "dirty-bar";
      bar.innerHTML =
        '<span>有未保存的修改，确定放弃吗？</span>' +
        '<div class="row" style="gap:6px">' +
        '<button type="button" class="tone-btn" data-variant="secondary" data-dirty-stay>继续编辑</button>' +
        '<button type="button" class="tone-btn" data-variant="destructive" data-dirty-drop>放弃修改</button>' +
        "</div>";
      bar.querySelector("[data-dirty-stay]").onclick = () => bar.remove();
      bar.querySelector("[data-dirty-drop]").onclick = () => {
        modalDirtyCheck = null;
        modal.close();
      };
      bottom.prepend(bar);
      return;
    }
    return;
  }
  modal.close();
}

modal.addEventListener("cancel", (e) => {
  if (!s) return;
  e.preventDefault();
  requestModalClose();
});
modal.addEventListener("mousedown", (e) => {
  if (!s || e.target !== modal) return;
  modal._backdropDown = true;
});
modal.addEventListener("click", (e) => {
  if (s && e.target === modal && modal._backdropDown) {
    modal._backdropDown = false;
    requestModalClose();
  }
});

function show(title, html, submit, label = "保存", opts = {}) {
  if (typeof modal._viewCleanup === "function") {
    modal._viewCleanup();
    modal._viewCleanup = null;
  }
  modalDirtyCheck = null;
  if (modal.open && s)
    trail.push({
      nodes: [...modal.childNodes],
      finder: modal.classList.contains("finder"),
      scroll: modal.scrollTop,
      focus: document.activeElement,
    });
  else trail.length = 0;
  const isLogin = !s;
  const isFinder = s && html.includes('id="query"');
  modal.classList.toggle("login", isLogin);
  modal.classList.toggle("finder", isFinder);
  modal.innerHTML =
    '<div class="between panelTop tone-dialog-header">' +
    (isLogin ? document.querySelector(".brand").outerHTML : "") +
    (trail.length ? btn(icon(ChevronLeft, 16) + "返回", "back", "flat") : "") +
    '<h2 id="modalTitle" class="tone-dialog-title">' +
    title +
    "</h2>" +
    (s ? btn(icon(X) + '<span class="sr">关闭</span>', "close", "flat tone-overlay-close") : "") +
    "</div>" +
    (submit
      ? isLogin
        ? "<form>" +
          html +
          '<div role="alert" class="error tone-field-error"></div>' +
          '<button class="primary tone-btn" data-variant="primary">' +
          label +
          "</button></form>"
        : '<form><div class="panelBody tone-dialog-body">' +
          html +
          '</div><div class="panelBottom tone-dialog-footer">' +
          '<div role="alert" class="error tone-field-error"></div>' +
          '<span class="hint-kbd">Ctrl+Enter 保存</span>' +
          '<button type="button" class="tone-btn" data-variant="secondary" data-modal-cancel>取消</button>' +
          (opts.saveAndContinue
            ? `<button type="button" class="tone-btn" data-variant="secondary" data-save-continue>${esc(opts.saveAndContinueLabel || "保存并继续新增")}</button>`
            : "") +
          '<button class="primary tone-btn" data-variant="primary">' +
          label +
          "</button></div></form>"
      : `<div class="${isFinder ? "stack" : "panelBody tone-dialog-body stack"}">` + html + "</div>");

  if (modal.querySelector("#itemFilter")) setupItemFilter();
  if (modal.querySelector(".tone-dropzone")) setupDropzones(modal);
  if (!modal.open) modal.showModal();
  const bodyEl = modal.querySelector(".panelBody");
  if (bodyEl) bodyEl.scrollTop = 0;
  else modal.scrollTop = 0;
  if (submit) modal.querySelector("input,select,textarea")?.focus();
  else if (s)
    modal.querySelector("[data-a=close]")?.focus({ preventScroll: true });

  if (submit) {
    const form = modal.querySelector("form");
    const serialize = () => {
      const fd = new FormData(form);
      return JSON.stringify([...fd.entries()]);
    };
    const initialSnap = serialize();
    if (s && !opts.skipDirtyCheck) {
      modalDirtyCheck = () => serialize() !== initialSnap;
    }

    const cancelBtn = modal.querySelector("[data-modal-cancel]");
    if (cancelBtn) cancelBtn.onclick = () => requestModalClose();

    const doSubmit = async (keepOpen = false) => {
      if (busy) return;
      busy = true;
      const data = Object.fromEntries(new FormData(form));
      for (const input of form.querySelectorAll("[type=number]"))
        data[input.name] = input.valueAsNumber;
      const save = form.querySelector(".primary");
      const contBtn = form.querySelector("[data-save-continue]");
      setBtnLoading(save, true, label);
      if (contBtn) contBtn.disabled = true;
      const errBox = modal.querySelector(".error");
      if (errBox) errBox.textContent = "";
      try {
        if (keepOpen && opts.saveAndContinue) {
          await opts.saveAndContinue(data, form);
          const nextSnap = serialize();
          modalDirtyCheck = () => serialize() !== nextSnap;
        } else {
          await submit(data);
          if (!modal.open) modalDirtyCheck = null;
        }
      } catch (err) {
        if (errBox) errBox.textContent = err.message;
        else toast(err.message, { type: "error" });
      } finally {
        setBtnLoading(save, false, label);
        if (contBtn) contBtn.disabled = false;
        busy = false;
      }
    };

    const contBtn = modal.querySelector("[data-save-continue]");
    if (contBtn) contBtn.onclick = () => doSubmit(true);

    form.addEventListener("input", (ev) => {
      if (ev.target?.getAttribute?.("aria-invalid") === "true")
        ev.target.removeAttribute("aria-invalid");
      ev.target?.classList?.remove?.("is-field-error");
      const bar = modal.querySelector(".dirty-bar");
      if (bar) bar.remove();
    });
    form.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        doSubmit(false);
      }
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      doSubmit(false);
    };
  }
}
const sessionKey = "ways-session";
if (!offline) sessionStorage.removeItem("ways");
const authorization = () =>
  "Bearer " + (sessionStorage.getItem(sessionKey) || "");
async function sync(a) {
  const seq = ++syncSeq;
  let next;
  if (offline) {
    next = JSON.parse(localStorage.getItem(storageKey)) || {
      ...sample(),
      user: { name: "演示管理员", role: "管理员" },
      demo: true,
    };
    if (!Array.isArray(productBomRows)) {
      try {
        const raw = localStorage.getItem(prodBomStorageKey);
        productBomRows = raw ? JSON.parse(raw) : sampleProductBom();
      } catch {
        productBomRows = sampleProductBom();
      }
    }
    if (a) {
      if (s.version !== next.version) throw Error("请先刷新");
      apply(next, a, undefined, { bomRows: productBomRows });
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
    if (!a && seq !== syncSeq) return;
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
  if (!offline && !Array.isArray(productBomRows)) {
    ensureProductBomRows()
      .then(() => {
        if (s && !modal.open) render();
      })
      .catch(() => {});
  }
  if (a) {
    if (a.type === "whReturn") {
      toast("已退料入库 · " + a.rows.length + " 笔", {
        type: "success", actionLabel: "查看流水",
        onAction: () => { whTab = "docs"; go(6); },
      });
    } else if (a.type === "packIssue") {
      toast(
        `已完成包装发料（${a.planIds?.length || 0} 张计划已标识「已配料」）`,
        {
          type: "success",
          actionLabel: "查看矩阵表",
          onAction: () => {
            planLayout = "matrix";
            planPackFilter = "";
            filter = "";
            collapsedNav.delete(3);
            go(3);
          },
        },
      );
    } else if (a.type === "planBatch") {
      toast(`已新增 ${a.rows.length} 张生产计划，共 ${fmt(a.rows.reduce((sum, r) => sum + r.qty, 0))} 件`, { type: "success" });
    } else if (a.type === "cancelPlan") {
      toast(a.id + " 已取消，可在生产计划 → 已取消中查看", { type: "success" });
    } else if (a.type === "revise" && pendingMatrixUndo) {
      const undoInfo = pendingMatrixUndo;
      pendingMatrixUndo = null;
      toast(undoInfo.message || "已调整生产计划", {
        type: "success",
        actionLabel: undoInfo.undoPayload ? "撤销" : undefined,
        onAction: undoInfo.undoPayload
          ? () => {
              planMatrixFlashId = undoInfo.undoPayload.id || "";
              sync(undoInfo.undoPayload).catch((err) =>
                toast("撤销失败：" + (err?.message || "请重试"), { type: "error" }),
              );
            }
          : undefined,
      });
    } else if (a.type === "whPickCreate" && a.scope === "packaging") {
      toast("已下发包装领料单至 PDA（拣完自动标识「已配料」）", {
        type: "success",
        actionLabel: "查看领料单",
        onAction: () => {
          whTab = "picks";
          go(6);
        },
      });
    } else {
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
  }
}
const prodBomStorageKey = "ways-product-bom-v2";
let productBomRows = null;
function createProductBomApi() {
  if (offline) {
    const read = () => {
      try {
        const raw = localStorage.getItem(prodBomStorageKey);
        if (raw) return JSON.parse(raw);
      } catch {}
      const seed = sampleProductBom();
      localStorage.setItem(prodBomStorageKey, JSON.stringify(seed));
      return seed;
    };
    const write = (rows) =>
      localStorage.setItem(prodBomStorageKey, JSON.stringify(rows));
    const nowText = () =>
      new Date().toISOString().slice(0, 19).replace("T", " ");
    return {
      async list() {
        const rows = read();
        productBomRows = rows;
        return { rows };
      },
      async create(payload) {
        const rows = read();
        const item = normalizeProductBomRow(payload);
        const id = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
        const row = {
          id,
          ...item,
          updated_at: nowText(),
          updated_by: s?.user?.name || "演示管理员",
        };
        rows.push(row);
        write(rows);
        productBomRows = rows;
        return { row };
      },
      async update(id, payload) {
        const rows = read();
        const idx = rows.findIndex((r) => Number(r.id) === Number(id));
        if (idx < 0) throw Error("BOM 记录不存在");
        const item = normalizeProductBomRow(payload);
        const row = {
          id: rows[idx].id,
          ...item,
          updated_at: nowText(),
          updated_by: s?.user?.name || "演示管理员",
        };
        rows[idx] = row;
        write(rows);
        productBomRows = rows;
        return { row };
      },
      async remove(id) {
        const rows = read();
        const next = rows.filter((r) => Number(r.id) !== Number(id));
        if (next.length === rows.length) throw Error("产品 BOM 记录不存在");
        write(next);
        productBomRows = next;
        return { ok: true, id: Number(id) };
      },
      async batchDelete(ids) {
        const removeSet = new Set(ids.map(Number));
        const rows = read();
        const next = rows.filter((r) => !removeSet.has(Number(r.id)));
        write(next);
        productBomRows = next;
        return { ok: true, deleted: rows.length - next.length };
      },
    };
  }
  async function request(path = "", options = {}) {
    const r = await fetch("/api/product-bom" + path, {
      ...options,
      headers: {
        Authorization: authorization(),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401) {
      sessionStorage.removeItem(sessionKey);
      login(new URLSearchParams(location.search).get("activate") === "1");
      throw Error("请重新登录");
    }
    if (!r.ok) throw Error(data.error || "服务暂不可用");
    return data;
  }
  return {
    list: () => request(""),
    create: (payload) =>
      request("", { method: "POST", body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request("/" + encodeURIComponent(id), {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    remove: (id) =>
      request("/" + encodeURIComponent(id), { method: "DELETE" }),
    batchDelete: (ids) =>
      request("/batch-delete", {
        method: "POST",
        body: JSON.stringify({ ids }),
      }),
  };
}
async function ensureProductBomRows(force = false) {
  if (!force && Array.isArray(productBomRows)) return productBomRows;
  const res = await createProductBomApi().list();
  productBomRows = Array.isArray(res?.rows) ? res.rows : [];
  return productBomRows;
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
  const next = +p;
  if (next !== 9) activeBomCtrl = null;
  page = next;
  collapsedNav.delete(next);
  filter = f;
  periodMode = "";
  demandTab = "";
  demandKind = "";
  demandProject = "";
  q = "";
  modal.close();
  render();
  window.scrollTo(0, 0);
};
const allow = (t) => can(s.user.role, t);
const act = (t, id = "", c = "primary", label = types[t], i) =>
  allow(t) ? btn(label, t + ":" + id, c, i) : "";
function within(dt, end = dt) {
  if (!periodMode) return true;
  const start = dt.slice(0, 10),
    finish = (end || dt).slice(0, 10);
  if (periodMode === "月")
    return (
      start <= periodDay.slice(0, 7) + "-31" &&
      finish >= periodDay.slice(0, 7) + "-01"
    );
  if (periodMode === "日") return start <= periodDay && finish >= periodDay;
  const monMs =
    Date.parse(periodDay) -
    ((new Date(periodDay).getUTCDay() + 6) % 7) * 86400000;
  const mon = new Date(monMs).toISOString().slice(0, 10);
  const sun = new Date(monMs + 6 * 86400000).toISOString().slice(0, 10);
  return start <= sun && finish >= mon;
}
const progress = (a, b) => {
  const pct = b > 0 ? Math.round((100 * a) / b) : 0;
  return (
    '<div class="row">' + toneProgress(pct, pct >= 100 ? "success" : "accent", "签收进度", true) +
    pct +
    "%</div>"
  );
};
function calculate() {
  d = analyze(s, productBomRows);
  batches = d.batches;
  plans = d.plans;
  itemIndexMap.clear();
  s.items.forEach((i, idx) => itemIndexMap.set(key(i.site, i.sku), idx));
  items = page === 5 && site ? s.items.filter((i) => i.site === site) : s.items;
  orders = d.orders.filter(
    (o) =>
      page !== 1 ||
      (within(o.period, o.periodEnd) &&
        (!demandKind || o.kind === demandKind) &&
        (!demandProject || o.project === demandProject)),
  );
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
      m.p.id +
        " · " +
        (m.material?.name || m.name || m.sku) +
        " 缺 " +
        fmt(m.gap) +
        (m.unit ? " " + m.unit : " 件") +
        (!m.material ? "（待建档）" : ""),
      "production:" + m.p.id,
    );
  for (const p of plans.filter(
    (p) =>
      p.left &&
      (p.unlinked || !p.parts.length || (p.startDate || p.due) < day()),
  ))
    risk(
      "red",
      ShieldAlert,
      p.unlinked
        ? "待关联仓库编码"
        : !p.parts.length
          ? "未维护 BOM"
          : "已过开工日",
      p.id + " · " + (p.project ? p.project + " / " : "") + p.productName,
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
  for (const o of d.orders.filter((o) => o.pendingChange))
    risk(
      "red",
      ShieldAlert,
      "需求变更待确认",
      o.id +
        " · " +
        o.pendingChange.op +
        "至 " +
        fmt(o.pendingChange.qty) +
        " 件",
      "demand:" + o.id,
    );
  for (const o of d.orders.filter(
    (o) => o.status === "已取消" && o.allocated > o.receivedQty,
  ))
    risk(
      "red",
      ClipboardList,
      "已取消需求仍有交付批次",
      o.id + " · 未完成 " + fmt(o.allocated - o.receivedQty) + " 件",
      "demand:" + o.id,
    );
  for (const o of d.orders.filter((o) => o.offsetMismatch > 0))
    risk(
      "orange",
      ClipboardList,
      "需求冲抵存在差异",
      o.id + " · 冲抵差额 " + fmt(o.offsetMismatch) + " 件",
      "demand:" + o.id,
    );
  for (const o of d.orders.filter(
    (o) => o.status === "生效中" && !o.deliverableMappings.length,
  ))
    risk(
      "orange",
      Boxes,
      "客户件号未映射可交付编码",
      o.customer + " · " + o.part + "（" + o.id + "）",
      "demand:" + o.id,
    );
  for (const o of d.orders.filter(
    (o) => o.status !== "已取消" && o.balance && o.kind === kinds[0],
  ))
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
function buildNavTree() {
  const allOrders = d.orders || [];
  const allBatches = d.batches || [];
  const allPlans = d.plans || [];
  const allParts = d.plans
    ? d.plans.flatMap((p) => p.parts || [])
    : parts || [];
  const demandConflicts = allOrders.filter((o) => o.pendingChange).length;
  const deliveryPending = allBatches.filter((b) => b.received < b.qty).length;
  const deliveryGap = allBatches.filter((b) => b.gap > 0).length;
  const planPending = allPlans.filter((p) => p.left > 0).length;
  const kittingShort = allParts.filter((m) => m.gap > 0).length;

  const invRows = buildInventoryRows();
  const invDiff = invRows.filter((r) => r.diff != null && r.diff !== 0);
  const invLoss = invDiff.filter((r) => r.diff < 0).length;
  const invNoErp = invRows.filter((r) => r.erpStock == null).length;
  const invUnbinned = invRows.filter((r) => r.unbinned !== 0).length;
  const invZeroFree = invRows.filter((r) => r.free <= 0).length;
  const invSpecial = invRows.filter((r) => r.specialLot).length;

  const whStockCnt = (s.whStocks || []).filter(
    (w) => (!site || w.site === site) && w.qty > 0,
  ).length;
  const whPickCnt = (s.whPickTasks || []).filter(
    (t) =>
      (!site || t.site === site) &&
      t.status !== "已完成" &&
      t.status !== "已取消",
  ).length;
  const whLocCnt = (s.whLocations || []).filter(
    (l) => !site || l.site === site,
  ).length;
  const whDocCnt = (s.whDocs || []).filter(
    (doc) => !site || doc.site === site,
  ).length;

  const riskLate = risks.filter((r) => r.title === "客户收货逾期").length;
  const riskDelivery = risks.filter((r) => r.a.startsWith("delivery:")).length;
  const riskProd = risks.filter((r) => r.a.startsWith("production:")).length;
  const riskDemand = risks.filter((r) => r.a.startsWith("demand:")).length;

  const bomCount = Array.isArray(productBomRows) ? productBomRows.length : 0;
  const unpackedPlanCount = allPlans.filter(
    (p) => p.packPartCount > 0 && (p.left ?? p.qty - p.done) > 0 && (p.packStatus || "待配料") === "待配料",
  ).length;

  return [
    { section: "概览", page: 0, children: [] },
    {
      section: "业务管理",
      page: 1,
      badge: demandConflicts > 0 ? { n: demandConflicts, tone: "danger" } : null,
      children: [
        { key: "demand:", label: "全部需求", active: page === 1 && !demandTab, count: allOrders.length },
        { key: "demand:net", label: "净需求与冲抵", active: page === 1 && demandTab === "net" },
        {
          key: "demand:conflict",
          label: "待确认冲突",
          active: page === 1 && demandTab === "conflict",
          count: demandConflicts,
          tone: demandConflicts ? "danger" : "",
        },
        {
          key: "demand:customers",
          label: "客户信息",
          active: page === 1 && demandTab === "customers",
          count: (s.customerInfos || []).length,
        },
        {
          key: "demand:mappings",
          label: "件号映射",
          active: page === 1 && demandTab === "mappings",
          count: (s.partMappings || []).length,
        },
        {
          key: "demand:revisions",
          label: "版本记录",
          active: page === 1 && demandTab === "revisions",
          count: (s.demandRevisions || []).length,
        },
      ],
    },
    {
      page: 2,
      badge: deliveryGap > 0 ? { n: deliveryGap, tone: "warning" } : null,
      children: [
        { key: "delivery:", label: "全部批次", active: page === 2 && !filter, count: allBatches.length },
        {
          key: "delivery:pending",
          label: "待交付",
          active: page === 2 && filter === "pending",
          count: deliveryPending,
        },
        {
          key: "delivery:gap",
          label: "交付缺口",
          active: page === 2 && filter === "gap",
          count: deliveryGap,
          tone: deliveryGap ? "warning" : "",
        },
      ],
    },
    {
      page: 3,
      children: [
        { key: "plan:", label: "全部计划", active: page === 3 && planLayout !== "matrix" && !filter, count: allPlans.length },
        {
          key: "plan:pending",
          label: "未完工",
          active: page === 3 && planLayout !== "matrix" && filter === "pending",
          count: planPending,
        },
        { key: "plan:cancelled", label: "已取消", active: page === 3 && planLayout !== "matrix" && filter === "cancelled", count: allPlans.filter(p => p.cancelledAt).length },
        {
          key: "plan:matrix",
          label: "矩阵视图",
          active: page === 3 && planLayout === "matrix",
        },
      ],
    },
    {
      page: 4,
      badge: kittingShort > 0 ? { n: kittingShort, tone: "danger" } : null,
      children: [
        { key: "kitting:", label: "全部明细", active: page === 4 && !filter, count: allParts.length },
        {
          key: "kitting:pending",
          label: "仅缺料",
          active: page === 4 && filter === "pending",
          count: kittingShort,
          tone: kittingShort ? "danger" : "",
        },
      ],
    },
    {
      page: 5,
      badge: invDiff.length > 0 ? { n: invDiff.length, tone: "warning" } : null,
      children: [
        { key: "inv:all", label: "全部物料", active: page === 5 && invState.chip === "all", count: invRows.length },
        {
          key: "inv:diff",
          label: "账实差异",
          active: page === 5 && invState.chip === "diff",
          count: invDiff.length,
          tone: invDiff.length ? "warning" : "",
        },
        {
          key: "inv:loss",
          label: "盘亏预警",
          active: page === 5 && invState.chip === "loss",
          count: invLoss,
          tone: invLoss ? "danger" : "",
        },
        {
          key: "inv:unbinned",
          label: "货位未对齐",
          active: page === 5 && invState.chip === "unbinned",
          count: invUnbinned,
          tone: invUnbinned ? "warning" : "",
        },
        {
          key: "inv:zeroFree",
          label: "零可用",
          active: page === 5 && invState.chip === "zeroFree",
          count: invZeroFree,
          tone: invZeroFree ? "danger" : "",
        },
        {
          key: "inv:noErp",
          label: "未同步金蝶",
          active: page === 5 && invState.chip === "noErp",
          count: invNoErp,
        },
        {
          key: "inv:specialLot",
          label: "废品 / 客供",
          active: page === 5 && invState.chip === "specialLot",
          count: invSpecial,
        },
      ],
    },
    {
      page: 6,
      badge: whPickCnt > 0 ? { n: whPickCnt, tone: "warning" } : null,
      children: [
        { key: "wh:", label: "库位库存", active: page === 6 && !whTab, count: whStockCnt },
        {
          key: "wh:picks",
          label: "领料任务",
          active: page === 6 && whTab === "picks",
          count: whPickCnt,
          tone: whPickCnt ? "warning" : "",
        },
        { key: "wh:locations", label: "库位档案", active: page === 6 && whTab === "locations", count: whLocCnt },
        { key: "wh:docs", label: "出入库流水", active: page === 6 && whTab === "docs", count: whDocCnt },
      ],
    },
    {
      page: 9,
      children: [
        { key: "bom:calc", label: "用料计算", active: page === 9 && bomTab === "calc" },
        {
          key: "bom:pack",
          label: "包装配料",
          active: page === 9 && bomTab === "pack",
          count: unpackedPlanCount || null,
          tone: unpackedPlanCount ? "warning" : "",
        },
        { key: "bom:materials", label: "包材数据库", active: page === 9 && bomTab === "materials", count: s.packMaterials?.length || null },
        { key: "bom:bom", label: "BOM 浏览器", active: page === 9 && bomTab === "bom" },
        {
          key: "bom:flat",
          label: "全部明细",
          active: page === 9 && bomTab === "flat",
          count: bomCount || null,
        },
        { key: "bom:where", label: "物料反查", active: page === 9 && bomTab === "where" },
      ],
    },
    {
      section: "监督与追溯",
      page: 7,
      badge: { n: risks.length, tone: "danger" },
      children: [
        { key: "risk:", label: "全部异常", active: page === 7 && !filter, count: risks.length },
        {
          key: "risk:late",
          label: "收货逾期",
          active: page === 7 && filter === "late",
          count: riskLate,
          tone: riskLate ? "danger" : "",
        },
        { key: "risk:delivery", label: "交付异常", active: page === 7 && filter === "delivery", count: riskDelivery },
        { key: "risk:production", label: "生产异常", active: page === 7 && filter === "production", count: riskProd },
        { key: "risk:demand", label: "需求与分批", active: page === 7 && filter === "demand", count: riskDemand },
      ],
    },
    { page: 8, children: [] },
  ];
}

function currentSubMeta() {
  if (page === 1) {
    const map = {
      "": {
        label: "",
        title: "客户需求",
        desc: "仅支持人工录入（来源：SRM / 邮件）；当月正式订单可分解至交付计划，未来 3 月预测按时间轴滚动对比",
      },
      net: {
        label: "净需求与冲抵",
        title: "净需求与冲抵",
        desc: "按客户与件号核对有效数量、已冲抵、归属上级及净未转单余额",
      },
      conflict: {
        label: "待确认冲突",
        title: "待确认冲突",
        desc: "处置低于已分批/已发货数量或已有发货仍申请取消的需求变更",
      },
      customers: {
        label: "客户信息",
        title: "客户信息",
        desc: "集中维护客户名称、项目、客户基地、客户件号、默认收货点与默认需求来源",
      },
      mappings: {
        label: "件号映射",
        title: "件号映射",
        desc: "维护客户件号与公司内部仓库、物料编码的对应关系及交付/生产开关",
      },
      revisions: {
        label: "版本记录",
        title: "需求版本记录",
        desc: "按时间倒序追溯每次需求录入、导入与变更快照，点击条目查看变动明细",
      },
    };
    return map[demandTab] || map[""];
  }
  if (page === 2) {
    const sub = filter === "gap" ? "交付缺口" : filter === "pending" ? "待交付" : "";
    return {
      label: sub,
      title: sub ? "交付计划 · " + sub : "交付计划",
      desc: "按主机厂要求到货时间排序 · 北京时间",
    };
  }
  if (page === 3) {
    const sub =
      planLayout === "matrix"
        ? "矩阵视图"
        : filter === "pending"
          ? "未完工"
          : filter === "cancelled" ? "已取消" : "";
    return {
      label: sub,
      title: sub ? "生产计划 · " + sub : "生产计划",
      desc:
        planLayout === "matrix"
          ? "按产品 × 开工日展示排产计划与包装配料状态，物料发出后自动标识「已配料」"
          : "按项目名称、产品、数量和开工日排产，自动联动产品 BOM 数据库、物料齐套与包装配料",
    };
  }
  if (page === 4) {
    const sub = filter === "pending" ? "仅缺料" : "";
    return {
      label: sub,
      title: sub ? "物料齐套 · " + sub : "物料齐套",
      desc: "按单层 BOM 汇总，按同仓剩余库存计算齐套数量",
    };
  }
  if (page === 5) {
    const labels = {
      all: "",
      diff: "账实差异",
      loss: "盘亏预警",
      noErp: "未同步金蝶",
      unbinned: "货位未对齐",
      zeroFree: "零可用",
      specialLot: "废品 / 客供",
    };
    const sub = labels[invState.chip] || "";
    return {
      label: sub,
      title: sub ? "库存管理 · " + sub : "库存管理",
      desc: "同仓台账数量直接参与交付分配和生产齐套计算",
    };
  }
  if (page === 6) {
    const labels = {
      "": "库位库存",
      picks: "领料任务",
      locations: "库位档案",
      docs: "出入库流水",
    };
    return {
      label: labels[whTab] || "",
      title: labels[whTab] ? "仓储作业 · " + labels[whTab] : "仓储作业",
      desc: "库位档案、货位库存、扫码快速出入库，并与库存管理台账实时联动",
    };
  }
  if (page === 7) {
    const labels = {
      "": "",
      late: "收货逾期",
      delivery: "交付异常",
      production: "生产异常",
      demand: "需求与分批",
    };
    const sub = labels[filter] || "";
    return {
      label: sub,
      title: sub ? "异常中心 · " + sub : "异常中心",
      desc: "按交付、生产、库存和订单逐项核查",
    };
  }
  if (page === 9) {
    const labels = {
      calc: "用料计算",
      pack: "包装配料",
      materials: "包材数据库",
      bom: "BOM 浏览器",
      flat: "全部明细",
      where: "物料反查",
    };
    return {
      label: labels[bomTab] || "",
      title: "BOM 与配料 · " + (labels[bomTab] || "用料计算"),
      desc:
        bomTab === "materials"
          ? "按物料编码维护包材。仅启用的编码参与包装配料，辅料请勿录入。"
          : bomTab === "pack"
          ? "按 BOM 子项编码匹配包材数据库 · 仅计算已启用的包材，整箱取整或按比例折算"
          : "统一 BOM 数据库 · 纸箱 / 吸塑盘 / 隔板 / 珍珠棉 / 袋类 / 干燥剂等按整箱向上取整，其余按比例折算",
    };
  }
  return {
    label: "",
    title: ["运营工作台", ...pages.slice(1)][page],
    desc:
      page === 0
        ? "今日应到 " +
          batches.filter((b) => b.when.startsWith(day()) && b.received < b.qty)
            .length +
          " 批，另有 " +
          batches.filter((b) => b.late && !b.when.startsWith(day())).length +
          " 批往期交付逾期"
        : "记录各岗位提交的业务变更",
  };
}

function renderSidebarNav() {
  const tree = buildNavTree();
  $("nav").innerHTML = tree
    .map((group) => {
      const hasChildren = group.children.length > 0;
      const expanded = hasChildren && isNavExpanded(group.page);
      const isActivePage = page === group.page;
      const anyChildActive = group.children.some((c) => c.active);
      const parentCls = isActivePage
        ? expanded && anyChildActive
          ? "active-parent"
          : "active"
        : "";
      const badgeHtml =
        group.badge && (!expanded || group.page === 7)
          ? `<em class="${group.badge.tone === "warning" ? "warn" : ""}">${group.badge.n}</em>`
          : "";
      const sectionHtml = group.section ? `<small>${group.section}</small>` : "";
      if (!hasChildren) {
        return (
          sectionHtml +
          btn(
            `<span>${pages[group.page]}</span>${badgeHtml}`,
            "go:" + group.page,
            parentCls,
            icons[group.page],
          ).replace("<button ", `<button title="${esc(pages[group.page])}" `)
        );
      }
      return (
        sectionHtml +
        `<div class="nav-group${expanded ? " is-open" : ""}${isActivePage ? " is-current" : ""}" data-nav-group="${group.page}">` +
        `<div class="nav-parent-row">` +
        btn(
          `<span>${pages[group.page]}</span>${badgeHtml}`,
          "go:" + group.page,
          parentCls,
          icons[group.page],
        ).replace("<button ", `<button title="${esc(pages[group.page])}" `) +
        `<button type="button" class="nav-caret" data-a="navToggle:${group.page}" aria-expanded="${expanded}" aria-label="${expanded ? "收起" : "展开"}${pages[group.page]}子菜单" title="${expanded ? "收起子菜单" : "展开子菜单"}">${icon(ChevronRight, 14)}</button>` +
        `</div>` +
        `<div class="nav-children" ${expanded ? "" : "hidden"}>` +
        group.children
          .map((c) => {
            const countHtml =
              c.count != null && (c.count > 0 || c.tone)
                ? `<b class="nav-child-count${c.tone ? " " + c.tone : ""}">${c.count}</b>`
                : c.count === 0
                  ? `<b class="nav-child-count zero">0</b>`
                  : "";
            return `<button type="button" data-a="navSub:${esc(c.key)}" class="nav-child${c.active ? " active" : ""}" title="${esc(c.label)}"${c.active ? ' aria-current="page"' : ""}><span>${esc(c.label)}</span>${countHtml}</button>`;
          })
          .join("") +
        `</div></div>`
      );
    })
    .join("");
  const currentBtn = $("nav .active");
  if (currentBtn && !currentBtn.hasAttribute("aria-current")) {
    currentBtn.setAttribute("aria-current", "page");
  }
}

function updateHeaderBreadcrumb() {
  const meta = currentSubMeta();
  const crumbEl = $("header .crumb-path");
  if (crumbEl) {
    crumbEl.innerHTML = meta.label
      ? `<span>${esc(pages[page])}</span>${icon(ChevronRight, 14)}<b>${esc(meta.label)}</b>`
      : `<b>${esc(pages[page])}</b>`;
  }
  const h1 = $("article .title h1");
  if (h1) h1.textContent = meta.title;
}

function syncNavActive() {
  if (!$("nav")) return;
  renderSidebarNav();
  updateHeaderBreadcrumb();
}

function render() {
  calculate();
  if (page === 2) batches = batches.filter((b) => within(b.when));
  if (page === 3) plans = plans.filter((p) => within(p.startDate || p.due));
  renderSidebarNav();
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
  const meta = currentSubMeta();
  $("header").innerHTML =
    btn(icon(Menu), "menu", "mob flat") +
    btn("", "rail", "flat collapse") +
    '<span class="crumb">供应链协同 ' +
    icon(ChevronRight, 14) +
    '</span><span class="crumb-path">' +
    (meta.label
      ? `<span>${esc(pages[page])}</span>${icon(ChevronRight, 14)}<b>${esc(meta.label)}</b>`
      : `<b>${esc(pages[page])}</b>`) +
    "</span>" +
    btn(icon(Search), "lookup", "mob flat") +
    '<div class="user"><span class="row">' +
    icon(CalendarDays, 16) +
    day().replaceAll("-", " / ") +
    "</span>" +
    btn("", "density", "flat density") +
    btn("", "theme", "flat") +
    btn(icon(RefreshCw, 17), "reload", "flat") +
    btn(icon(Bell, 19), "go:7", "flat " + (risks.length ? "bell" : "")) +
    '<span class="avatar">' +
    esc(s.user.name[0]) +
    "</span><b>" +
    esc(s.user.name) +
    "</b>" +
    (!s.demo ? btn(icon(LogOut), "exit", "flat") : "") +
    "</div>";
  updateControls();
  const warehousePicker = () =>
    '<select class="tone-input" id="site" aria-label="选择仓库">' +
    opt("", "全部仓库", site) +
    [...new Set(s.items.map((i) => i.site))]
      .map((v) => opt(v, v, site))
      .join("") +
    "</select>";
  const headerActions = !page
    ? btn(
        icon(ChartNoAxesCombined, 16) +
          (chartsVisible() ? "收起图表" : "展开图表") +
          icon(chartsVisible() ? ChevronUp : ChevronDown, 14),
        "charts",
        "chartToggle",
      )
    : page === 1
      ? demandTab === "customers"
        ? act("customerInfo", "new", "primary", "新增客户信息", Plus)
        : demandTab === "mappings"
          ? act("partMapping", "new", "primary", "新增件号映射", Plus)
          : demandTab === "revisions"
            ? ""
            : act("order", "", "primary", "新增需求", Plus)
      : page === 2
        ? allow("batch")
          ? btn("从订单分批", "focus:1", "primary", Plus)
          : ""
        : page === 3
          ? btn("包装配料", "navSub:bom:pack", "", PackageOpen) +
            act("plan", "", "primary", "新增计划", Plus)
          : page === 5
            ? act("importStock", "", "primary", "导入库存", Upload) +
              act("item", "", "", "新增物料", Plus)
            : page === 6
              ? btn("扫码作业", "whScan", "primary", ScanLine) +
                act("whPickCreate", "", "", "下发领料单", ClipboardList) +
                act("whOutbound", "", "", "登记出库", ArrowUpRight) +
                act("whInbound", "", "", "入库上架", Plus) +
                act("whLocation", "", "", "新增库位", MapPin)
              : "";
  $("article").innerHTML =
    '<div class="between title"><div><h1>' +
    esc(meta.title) +
    "</h1><p>" +
    esc(meta.desc) +
    '</p></div><div class="row">' +
    (page === 5 || page === 6 ? warehousePicker() : "") +
    headerActions +
    "</div></div>" +
    renderReturnBar() +
    '<div id="body"></div>';
  if (activeStickyCleanup) {
    activeStickyCleanup();
    activeStickyCleanup = null;
  }
  if ((page === 3 && planView === "bom") || page === 9) {
    if (page === 3 && planView === "bom") {
      page = 9;
      planView = "plans";
      bomTab = "bom";
      collapsedNav.delete(9);
      syncNavActive();
    }
    const focusKey = window.__pendingBomKey || "";
    const focusTab = window.__pendingBomTab || "";
    window.__pendingBomKey = "";
    window.__pendingBomTab = "";
    if (["where", "flat", "bom", "calc", "pack"].includes(focusTab)) {
      bomTab = focusTab;
      syncNavActive();
    }
    if (bomTab === "materials") {
      activeBomCtrl = null;
      return mountPackMaterials($("#body"), {
        rows: s.packMaterials || [], canEdit: allow("packMaterial"),
        esc, tag, field, optField, show, sync,
      });
    }
    const initTab = bomTab === "where" ? "flat" : bomTab;
    const initSub = bomTab === "where" ? "where" : "flat";
    activeBomCtrl = mountProductBom($("#body"), {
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
      fmt,
      csvCell: csvCellSafe,
      highlightMatch,
      copyUnit,
      attachStickyHead,
      canEdit: allow("bom") || allow("packaging"),
      api: createProductBomApi(),
      initialRows: Array.isArray(productBomRows) ? productBomRows : null,
      sites: [...new Set(s.items.map((x) => x.site).filter(Boolean))],
      getLedger: () => ({
        items: s.items || [],
        whStocks: s.whStocks || [],
        available: d.available,
        plans: (d.plans || []).filter(p => !p.cancelledAt),
        key,
        canPick: allow("whPickCreate"),
        packMaterials: s.packMaterials,
        canPackIssue: allow("packIssue"),
      }),
      initialTab: initTab,
      initialSubView: initSub,
      initialProductKey: focusKey,
      hideBack: true,
      hideTabs: true,
      onOpenPick: () => {
        returnContext = {
          targetPage: 6,
          label: "BOM 与配料",
          detail: "用料计算",
          restore: () => {
            bomTab = "calc";
            go(9);
          },
        };
        whTab = "picks";
        go(6);
      },
      onOpenPlanMatrix: () => {
        planLayout = "matrix";
        planPackFilter = "";
        filter = "";
        collapsedNav.delete(3);
        go(3);
      },
      onIssuePackagingPick: (pendingPlans, totals) => {
        openPackagingPickModal(pendingPlans, totals);
      },
      onDirectIssuePackaging: (pendingPlans, totals) => {
        openDirectPackagingIssueModal(pendingPlans, totals);
      },
      onNavigate: (tab, subView) => {
        const next = tab === "flat" && subView === "where" ? "where" : tab;
        if (bomTab !== next) {
          bomTab = next;
          syncNavActive();
        }
      },
      onChange: (rows) => {
        productBomRows = rows;
        calculate();
        syncNavActive();
      },
    });
    return;
  }
  activeBomCtrl = null;
  if (page === 5) {
    renderInventoryPage($("#body"));
    if ($("#site"))
      $("#site").onchange = (e) => {
        site = e.target.value;
        invState.page = 1;
        render();
        $("#site")?.focus({ preventScroll: true });
      };
    return;
  }
  $("#body").innerHTML =
    page === 0
      ? home()
      : page === 7
        ? riskList()
        : page === 1 && demandTab === "customers"
          ? renderCustomersPage()
          : page === 1 && demandTab === "mappings"
            ? renderMappingsPage()
            : page === 1 && demandTab === "revisions"
              ? renderRevisionsPage()
              : page === 3 && planLayout === "matrix"
                ? renderPlanMatrix()
                : listing(page);
  for (const button of document.querySelectorAll(".tabs button,.switch button"))
    button.setAttribute("aria-pressed", button.classList.contains("selected"));
  $(".chartToggle")?.setAttribute("aria-expanded", chartsVisible());
  for (const [action, label] of Object.entries({
    menu: "打开菜单",
    reload: "刷新数据",
    "go:7": "异常中心",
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
  if ($("#demandProject"))
    $("#demandProject").onchange = (e) => {
      demandProject = e.target.value;
      render();
      $("#demandProject")?.focus({ preventScroll: true });
    };
  if ($("#demandKind"))
    $("#demandKind").onchange = (e) => {
      demandKind = e.target.value;
      render();
      $("#demandKind")?.focus({ preventScroll: true });
    };
  if ($("#planPackFilter"))
    $("#planPackFilter").onchange = (e) => {
      planPackFilter = e.target.value;
      render();
      $("#planPackFilter")?.focus({ preventScroll: true });
    };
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
  if (activeMatrixPopoverCleanup) {
    activeMatrixPopoverCleanup();
    activeMatrixPopoverCleanup = null;
  }
  if (page === 3 && planLayout === "matrix") {
    attachPlanMatrixInteractions();
  }
}
function search() {
  if (!$("#search")) return;
  let count = 0;
  const selector =
    page === 1 && !demandTab && demandView === "board"
      ? "article [data-filter-item]"
      : page === 1 && demandTab === "revisions"
        ? "article .risk"
        : page === 3 && planLayout === "matrix"
          ? "article .plan-matrix tbody tr:not(.plan-matrix-sum-row)"
          : "article .table tbody tr";
  for (const el of document.querySelectorAll(selector)) {
    const haystack = (el.dataset.search || el.textContent).toLowerCase();
    el.hidden = !haystack.includes(q.trim().toLowerCase());
    if (!el.hidden) count++;
  }
  const countEl = $("#count");
  if (countEl) countEl.textContent = "共 " + count + " 项";
  const emptyEl = $("#noResults");
  if (emptyEl) emptyEl.hidden = count > 0;
}
function lookup() {
  const buildRecords = () => {
    const bomCat = Array.isArray(productBomRows)
      ? buildProductBomCatalog(productBomRows)
      : { products: [] };
    return [
      ...bomCat.products.map((pr) => [
        "jumpBom:" + encodeURIComponent(pr.key),
        "BOM",
        pr.sku,
        pr.product_name,
        pr.project,
        pr.customer_code,
        ...pr.lines.map((l) => l.component_sku + " " + l.component_name).slice(0, 6),
      ]),
      ...s.items.map((i, n) => ["stock:" + n, "库存", i.sku, i.name, i.site]),
      ...d.plans.map((p) => [
        "production:" + p.id,
        p.cancelledAt ? "生产 · 已取消" : "生产",
        p.id,
        p.project || "",
        p.productName,
        p.sku || "",
        p.site || "",
        p.owner,
      ]),
      ...d.orders.map((o) => [
        "demand:" + o.id,
        "需求",
        o.id,
        o.customer,
        o.project,
        o.part,
        o.owner,
      ]),
      ...d.batches.map((b) => [
        "delivery:" + b.id,
        "交付",
        b.id,
        b.order?.customer || "",
        b.item?.name || "",
        b.site,
        b.po,
      ]),
      ...(s.whLocations || []).map((l) => [
        "whLoc:" + l.id,
        "库位",
        l.code,
        l.id,
        l.zone,
        l.site,
      ]),
    ];
  };

  let records = buildRecords();
  let activeIdx = 0;
  let lastMatches = [];

  show(
    "全局搜索",
    '<div class="search-wrap" style="width:100%"><input class="tone-input" style="width:100%" type="search" id="query" placeholder="搜产品 / SKU / BOM子件 / 单号 / 客户 / 库位" aria-label="全局搜索"><button type="button" class="search-clear" id="queryClear" hidden aria-label="清空">×</button></div>' +
      '<div id="results" style="max-height:56dvh;overflow:auto"></div>' +
      '<div class="between" style="padding-top:6px;border-top:1px solid var(--hair);font-size:11px;color:var(--muted)"><span class="pbom-kbd-hint"><kbd>↑</kbd><kbd>↓</kbd> 选择 · <kbd>Enter</kbd> 直达 · <kbd>Esc</kbd> 关闭</span><span id="lookupHint"></span></div>',
  );
  const input = $("#query");
  const clearBtn = $("#queryClear");
  const resultsEl = $("#results");
  const hintEl = $("#lookupHint");
  input.focus();

  const drawResults = () => {
    const rawTerm = input.value.trim();
    const terms = rawTerm.toLowerCase().split(/\s+/).filter(Boolean);
    clearBtn.hidden = !input.value;
    lastMatches = terms.length
      ? records.filter(([, ...fields]) => {
          const hay = fields.join(" ").toLowerCase();
          return terms.every((t) => hay.includes(t));
        })
      : records.slice(0, 40);
    const shown = lastMatches.slice(0, 50);
    if (activeIdx >= shown.length) activeIdx = 0;
    if (activeIdx < 0) activeIdx = Math.max(0, shown.length - 1);
    resultsEl.innerHTML =
      `<small style="display:block;padding:6px 4px">${terms.length ? `匹配 ${lastMatches.length} 条结果${lastMatches.length > 50 ? "（显示前 50 条）" : ""}` : "快捷直达"}</small>` +
      (shown.length
        ? shown
            .map(([action, kind, id, ...fields], i) => {
              const previewFields = fields.filter(Boolean).slice(0, 4).join(" · ");
              return (
                `<button type="button" data-a="${esc(action)}" class="tone-btn result ${i === activeIdx ? "is-active" : ""}" data-variant="ghost">` +
                tag(kind, kind === "BOM" ? "green" : kind === "库存" ? "blue" : "purple") +
                `<span><b>${highlightMatch(id, rawTerm)}</b><small>${highlightMatch(previewFields, rawTerm)}</small></span></button>`
              );
            })
            .join("")
        : '<div class="empty tone-empty-well" style="padding:18px">无匹配结果，请换个关键词</div>');
  };

  input.oninput = () => {
    activeIdx = 0;
    drawResults();
  };
  clearBtn.onclick = () => {
    input.value = "";
    activeIdx = 0;
    drawResults();
    input.focus();
  };
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (input.value) {
        input.value = "";
        activeIdx = 0;
        drawResults();
      } else {
        modal.close();
      }
      return;
    }
    const btns = [...resultsEl.querySelectorAll(".result")];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (btns.length) {
        activeIdx = (activeIdx + 1) % btns.length;
        btns.forEach((b, i) => b.classList.toggle("is-active", i === activeIdx));
        btns[activeIdx].scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (btns.length) {
        activeIdx = (activeIdx - 1 + btns.length) % btns.length;
        btns.forEach((b, i) => b.classList.toggle("is-active", i === activeIdx));
        btns[activeIdx].scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      btns[activeIdx]?.click();
    }
  };

  drawResults();
  if (!Array.isArray(productBomRows)) {
    if (hintEl) hintEl.textContent = "正在索引 BOM…";
    createProductBomApi()
      .list()
      .then((res) => {
        productBomRows = Array.isArray(res?.rows) ? res.rows : [];
        if (input.isConnected) {
          records = buildRecords();
          if (hintEl) hintEl.textContent = `已索引 ${productBomRows.length} 条 BOM`;
          drawResults();
        }
      })
      .catch(() => {
        if (hintEl) hintEl.textContent = "";
      });
  } else if (hintEl) {
    hintEl.textContent = `已索引 ${productBomRows.length} 条 BOM`;
  }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("aside").classList.remove("open");
  if (!s || modal.open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    lookup();
    return;
  }
  const tagName = (e.target?.tagName || "").toUpperCase();
  const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(tagName) || e.target?.isContentEditable;
  if (e.key === "/" && !isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const searchEl = [
      ...document.querySelectorAll(
        "#invSearch, #pbomNavSearch, #pbomFlatSearch, #pbomWhereSearch, #pbomCalcSearch, #search",
      ),
    ].find((el) => el.offsetParent !== null);
    if (searchEl) {
      e.preventDefault();
      e.stopPropagation();
      const prevVal = searchEl.value;
      const guardUntil = Date.now() + 120;
      const stripStraySlash = () => {
        if (Date.now() <= guardUntil && searchEl.value === prevVal + "/") {
          searchEl.value = prevVal;
          searchEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
      };
      searchEl.focus();
      searchEl.select?.();
      searchEl.addEventListener(
        "beforeinput",
        (ev) => {
          if (Date.now() <= guardUntil && ev.data === "/") {
            ev.preventDefault();
          }
        },
        { once: true },
      );
      setTimeout(stripStraySlash, 0);
      setTimeout(stripStraySlash, 40);
    }
    return;
  }
  if (e.target.matches("tr[data-a]") && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    e.target.click();
  }
});
const groups = [
  ["delivery", "交付异常", "var(--tone-chart-4)"],
  ["production", "生产异常", "var(--tone-chart-3)"],
  ["demand", "需求与分批", "var(--tone-chart-1)"],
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
  return `<section class="tone-card box summary"><div class="between"><h2>异常分布</h2>${btn("全部异常" + icon(ArrowRight, 15), "go:7", "flat")}</div>
 <div class="distribution"><button class="ring" data-a="go:7"><svg viewBox="0 0 100 100" fill="none" stroke-width="12"><circle cx="50" cy="50" r="42" stroke="var(--tone-bg-subtle)"/>${segments.join("")}</svg><b>${risks.length}</b><small>待处理</small></button><div>${links}</div></div>
 ${late.length ? btn(icon(Clock3, 17) + late.length + " 批收货逾期，优先跟进" + icon(ArrowRight, 16), "riskGroup:late", "urgent") : '<div class="clear">当前无逾期交付</div>'}</section>`;
}
function riskList() {
  const selected = risks.filter(
    (r) =>
      !filter ||
      (filter === "late"
        ? r.title === "客户收货逾期"
        : r.a.startsWith(filter + ":")),
  );
  return (
    '<section class="tone-card box">' +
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
      .join("") || '<div class="empty tone-empty-well">当前分类暂无异常</div>') +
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
  const peak = Math.max(4, ...data.map((a) => Math.max(a[1], a[2])));
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.ceil(peak / 4 / unit) * unit;
  return `<section class="tone-card box plot"><div class="between"><h2>交付趋势</h2>
  <div class="switch tone-segmented" role="group" aria-label="趋势时间范围">${[7, 14].map((n) => btn("未来 " + n + " 天", "range:" + n, n === range ? "selected" : "")).join("")}</div></div>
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
      lacking.filter((m) => m.material?.lead > 90).length,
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
          `<button class="tone-card tone-press stat" data-interactive="true" data-a="${mode}:${p}"><span class="statTitle">${badge(mode === "gap" ? PackageOpen : icons[p], c, 18)}${title}${icon(ArrowUpRight, 16)}</span><span class="num tone-tabular">${fmt(n)}<small>${unit}</small></span><small>${label} <b class="tone-tabular">${v}</b> ${unit}</small></button>`,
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
function demandBadge(o) {
  return o.pendingChange
    ? tag("待确认", "orange")
    : o.status === "已取消"
      ? tag("已取消", "red")
      : tag("生效中", "green");
}
function demandVisualHeader() {
  const scopedOrders = demandProject
    ? d.orders.filter((o) => o.project === demandProject)
    : d.orders;
  const active = scopedOrders.filter((o) => o.status !== "已取消");
  const curMonth = monthKey(0);
  const futureMonths = [monthKey(1), monthKey(2), monthKey(3)];
  const formalActive = active.filter((o) => o.kind === kinds[0]);
  const formalQty = formalActive.reduce((n, o) => n + o.qty, 0);
  const formalAllocated = formalActive.reduce((n, o) => n + o.allocated, 0);
  const formalBalance = formalActive.reduce((n, o) => n + o.balance, 0);
  const formalPendingCount = formalActive.filter((o) => o.balance > 0).length;
  const formalPct = formalQty
    ? Math.min(100, Math.round((100 * formalAllocated) / formalQty))
    : 0;

  const buckets = [
    {
      label: "当月正式订单",
      sub: curMonth,
      action: "demandFocus:order",
      total: formalQty,
      done: formalAllocated,
      left: formalBalance,
      kind: "order",
    },
    ...futureMonths.map((ym, idx) => {
      const list = active.filter(
        (o) => o.kind === kinds[1] && o.rawPeriod === ym,
      );
      return {
        label: `M+${idx + 1} 预测`,
        sub: ym,
        action: "demandMonth:" + ym,
        total: list.reduce((n, o) => n + o.qty, 0),
        done: list.reduce((n, o) => n + o.offsetOut, 0),
        left: list.reduce((n, o) => n + o.netQty, 0),
        kind: "forecast",
      };
    }),
  ];
  const peak = Math.max(1, ...buckets.map((b) => b.total));

  const srmList = active.filter((o) => o.source === "SRM");
  const mailList = active.filter((o) => o.source === "邮件");
  const srmQty = srmList.reduce((n, o) => n + o.qty, 0);
  const mailQty = mailList.reduce((n, o) => n + o.qty, 0);
  const sourceTotal = Math.max(1, srmQty + mailQty);
  const srmPct = Math.round((100 * srmQty) / sourceTotal);
  const conflicts = scopedOrders.filter((o) => o.pendingChange).length;
  const unmapped = active.filter((o) => !o.deliverableMappings.length).length;

  return (
    '<div class="middle">' +
    '<section class="tone-card box"><div class="between"><h2>当月正式订单与未来 3 月预测分布</h2>' +
    '<div class="row">' +
    btn(
      "待拆批订单",
      "demandFocus:order",
      demandKind === kinds[0] && filter ? "mini selected" : "mini",
    ) +
    btn(
      "月度预测",
      "demandFocus:forecast",
      demandKind === kinds[1] && !filter ? "mini selected" : "mini",
    ) +
    '</div></div><div class="demandBars">' +
    buckets
      .map((b) => {
        const h = b.total
          ? Math.max(12, Math.round((100 * b.total) / peak))
          : 4;
        const doneH = b.total ? Math.round((100 * b.done) / b.total) : 0;
        return (
          '<button type="button" class="demandCol" data-a="' +
          esc(b.action) +
          '"><div class="demandColTrack"><div class="demandColFill ' +
          b.kind +
          '" style="height:' +
          h +
          '%">' +
          (doneH > 0
            ? '<div class="demandColDone" style="height:' + doneH + '%"></div>'
            : "") +
          "</div></div><b>" +
          fmt(b.total) +
          "</b><span>" +
          esc(b.label) +
          "</span><small>" +
          esc(b.sub) +
          "<br>" +
          (b.kind === "order" ? "待拆 " : "净量 ") +
          fmt(b.left) +
          "</small></button>"
        );
      })
      .join("") +
    "</div></section>" +
    '<section class="tone-card box"><div class="between"><h2>分解进度与来源结构</h2>' +
    (conflicts
      ? btn("处理冲突 (" + conflicts + ")", "demandTab:conflict", "mini")
      : tag("当期无冲突", "green")) +
    '</div><div class="demandProgress" style="margin-top:14px">' +
    '<div class="between"><span>当期正式订单拆批进度</span><b>' +
    formalPct +
    "%</b></div>" +
    toneProgress(formalPct, formalPct >= 100 ? "success" : "accent", "当期正式订单拆批进度") +
    "<small>已分解至交付 " +
    fmt(formalAllocated) +
    " / 总量 " +
    fmt(formalQty) +
    " 件（待拆 " +
    formalPendingCount +
    " 笔 · " +
    fmt(formalBalance) +
    " 件）</small></div>" +
    '<div style="margin-top:14px"><div class="between"><small>来源占比（人工录入）</small><small>SRM ' +
    srmList.length +
    " 笔 · 邮件 " +
    mailList.length +
    ' 笔</small></div><div class="sourceBar"><i style="width:' +
    srmPct +
    '%"></i><i style="width:' +
    (100 - srmPct) +
    '%"></i></div><div class="between"><small>SRM：' +
    fmt(srmQty) +
    " 件</small><small>邮件：" +
    fmt(mailQty) +
    " 件</small></div></div>" +
    (unmapped
      ? '<div class="notice warn tone-alert" data-tone="warning" style="margin-top:12px">有 ' +
        unmapped +
        " 项生效中需求未映射可交付编码，请在「件号映射」核对。</div>"
      : "") +
    "</section></div>"
  );
}
function demandBoardHtml(filtered) {
  const formalOrders = filtered.filter(
    (o) =>
      o.kind === kinds[0] &&
      (!filter || (o.status !== "已取消" && o.balance > 0)),
  );
  const nonFormalOrders = filtered.filter((o) => o.kind !== kinds[0]);
  const futureMonths = [monthKey(1), monthKey(2), monthKey(3)];

  const formalSection =
    !demandKind || demandKind === kinds[0]
      ? '<div><div class="demandSectionHead"><h3>' +
        icon(ClipboardList, 18) +
        "正式订单 · 当期拆批卡片" +
        tag(formalOrders.length + " 笔", "purple") +
        "</h3><small>点击卡片查看详情或直接分解至交付计划</small></div>" +
        (formalOrders.length
          ? '<div class="demandGrid">' +
            formalOrders
              .map((o) => {
                const pct = o.qty
                  ? Math.min(100, Math.round((100 * o.allocated) / o.qty))
                  : 0;
                const mapInfo = o.deliverableMappings.length
                  ? tag(
                      esc(
                        o.deliverableMappings[0].sku +
                          " · " +
                          o.deliverableMappings[0].site,
                      ),
                      "blue",
                    )
                  : tag("待映射编码", "orange");
                const searchStr = [
                  o.id,
                  o.customer,
                  o.project,
                  o.customerSite,
                  o.part,
                  o.dest,
                  o.rawPeriod,
                  o.source,
                  o.owner,
                  o.deliverableMappings[0]?.sku || "",
                ].join(" ");
                return (
                  '<article class="tone-card demandCard" data-filter-item data-search="' +
                  esc(searchStr) +
                  '" data-a="demand:' +
                  esc(o.id) +
                  '"><div class="demandCardHead"><b>' +
                  esc(o.id) +
                  '</b><div class="row">' +
                  tag(esc(o.source), "blue") +
                  demandBadge(o) +
                  "</div></div><div><div><b>" +
                  esc(o.customer) +
                  (o.project ? " · " + esc(o.project) : "") +
                  (o.customerSite ? " · " + esc(o.customerSite) : "") +
                  "</b></div><small>客户件号 " +
                  esc(o.part) +
                  " · 交期 " +
                  esc(o.rawPeriod) +
                  (o.dest ? " · " + esc(o.dest) : "") +
                  '</small></div><div class="row">' +
                  mapInfo +
                  '</div><div class="demandProgress"><div class="between"><small>已分解 ' +
                  fmt(o.allocated) +
                  " / " +
                  fmt(o.qty) +
                  " " +
                  esc(o.unit) +
                  "</small><b>剩 " +
                  fmt(o.balance) +
                  '</b></div>' + toneProgress(pct, pct >= 100 ? "success" : "accent", "订单拆批进度") + '</div><div class="demandCardFoot">' +
                  btn("详情", "demand:" + o.id, "flat") +
                  '<div class="row">' +
                  (o.status !== "已取消" &&
                  !o.pendingChange &&
                  allow("reviseDemand")
                    ? btn("变更", "reviseDemand:" + o.id, "flat")
                    : "") +
                  (o.status !== "已取消" &&
                  !o.pendingChange &&
                  (o.balance > 0 || o.granularity === "month") &&
                  allow("batch")
                    ? act(
                        "batch",
                        o.id,
                        "mini",
                        o.balance ? "下推交付" : "追加交付",
                      )
                    : "") +
                  "</div></div></article>"
                );
              })
              .join("") +
            "</div>"
          : '<div class="notice tone-empty-well">当前筛选下暂无正式订单</div>') +
        "</div>"
      : "";

  const grouped = new Map();
  for (const o of nonFormalOrders) {
    const gk = JSON.stringify([o.customer, o.part]);
    if (!grouped.has(gk)) grouped.set(gk, []);
    grouped.get(gk).push(o);
  }
  const forecastSection =
    !filter && (!demandKind || demandKind !== kinds[0])
      ? '<div><div class="demandSectionHead"><h3>' +
        icon(CalendarDays, 18) +
        "预测与滚动需求 · 未来 3 月时间轴" +
        tag(grouped.size + " 组件号", "blue") +
        "</h3><small>按客户与客户件号对照当期订单及 M+1 ~ M+3 预测</small></div>" +
        (grouped.size
          ? '<div class="forecastList">' +
            [...grouped.values()]
              .map((list) => {
                const { customer, part } = list[0];
                const siblingPos = d.orders.filter(
                  (x) =>
                    x.customer === customer &&
                    x.part === part &&
                    (!demandProject || x.project === demandProject) &&
                    x.kind === kinds[0] &&
                    x.status !== "已取消",
                );
                const poTotal = siblingPos.reduce((n, x) => n + x.qty, 0);
                const poAlloc = siblingPos.reduce((n, x) => n + x.allocated, 0);
                const poPct = poTotal
                  ? Math.min(100, Math.round((100 * poAlloc) / poTotal))
                  : 0;
                const slotByMonth = new Map(
                  list
                    .filter((x) => x.kind === kinds[1])
                    .map((x) => [x.rawPeriod, x]),
                );
                const extraItems = list.filter(
                  (x) =>
                    x.kind !== kinds[1] || !futureMonths.includes(x.rawPeriod),
                );
                const mapSample = list.find(
                  (x) => x.deliverableMappings?.length,
                )?.deliverableMappings[0];
                const searchStr = [
                  customer,
                  list[0].project || "",
                  part,
                  mapSample?.sku || "",
                  ...list.map((x) => x.id + " " + x.rawPeriod + " " + x.source),
                ].join(" ");
                return (
                  '<div class="tone-card forecastCard" data-filter-item data-search="' +
                  esc(searchStr) +
                  '"><div class="between"><div><b>' +
                  esc(
                    customer +
                      (list[0].project ? " · " + list[0].project : "") +
                      " · " +
                      part,
                  ) +
                  "</b><small style='margin-left:8px'>" +
                  (mapSample
                    ? esc(mapSample.sku + " · " + mapSample.site)
                    : "待映射编码") +
                  "</small></div>" +
                  tag("当期正式订单 " + siblingPos.length + " 笔", "purple") +
                  '</div><div class="forecastCols">' +
                  '<div class="forecastSlot"><div class="between"><small>当期订单汇总</small>' +
                  tag(monthKey(0), "purple") +
                  '</div><div class="slotQty">' +
                  fmt(poTotal) +
                  ' <small>件</small></div>' + toneProgress(poPct, poPct >= 100 ? "success" : "info", "当期订单分批进度") + '<small>已分批 ' +
                  fmt(poAlloc) +
                  " · 剩余 " +
                  fmt(Math.max(0, poTotal - poAlloc)) +
                  "</small></div>" +
                  futureMonths
                    .map((ym, idx) => {
                      const fc = slotByMonth.get(ym);
                      if (!fc)
                        return (
                          '<div class="forecastSlot emptySlot"><small>M+' +
                          (idx + 1) +
                          " · " +
                          esc(ym) +
                          "</small><span>暂无该月预测</span></div>"
                        );
                      const offPct = fc.qty
                        ? Math.min(
                            100,
                            Math.round((100 * fc.offsetOut) / fc.qty),
                          )
                        : 0;
                      return (
                        '<button type="button" class="forecastSlot" data-a="demand:' +
                        esc(fc.id) +
                        '"><div class="between"><small>M+' +
                        (idx + 1) +
                        " · " +
                        esc(ym) +
                        '</small><div class="row">' +
                        tag(esc(fc.source), "blue") +
                        demandBadge(fc) +
                        '</div></div><div class="slotQty">' +
                        fmt(fc.qty) +
                        ' <small>件</small></div>' + toneProgress(offPct, "info", "预测冲抵进度") + '<small>已冲抵 ' +
                        fmt(fc.offsetOut) +
                        " · 净需求 " +
                        fmt(fc.netQty) +
                        "</small></button>"
                      );
                    })
                    .join("") +
                  "</div>" +
                  (extraItems.length
                    ? '<div class="demandChips">' +
                      extraItems
                        .map((x) =>
                          btn(
                            esc(
                              x.kind +
                                " " +
                                x.rawPeriod +
                                " · " +
                                fmt(x.qty) +
                                "件 (" +
                                x.source +
                                ")",
                            ),
                            "demand:" + x.id,
                            "mini",
                          ),
                        )
                        .join("") +
                      "</div>"
                    : "") +
                  "</div>"
                );
              })
              .join("") +
            "</div>"
          : '<div class="notice tone-empty-well">当前筛选下暂无预测或滚动需求</div>') +
        "</div>"
      : "";

  return (
    '<div class="demandBoard">' + formalSection + forecastSection + "</div>"
  );
}
function deliveryHistory(id) {
  const rows = s.logs.flatMap((log) =>
    (log.deliveryChanges || [])
      .filter((x) => x.po === id)
      .map(
        (x) =>
          `<tr><td>${beijing(log.time)}<small>${esc(log.user)}</small></td><td>${esc(types[log.type])}<small>${esc(log.ref)}</small></td>
    <td>${esc(x.month)}<small>${esc(x.status)}</small></td><td>${fmt(x.demand)}</td><td>${fmt(x.allocated)}</td>
    <td>${x.extraDelta > 0 ? "+" : ""}${fmt(x.extraDelta)}</td><td>${fmt(x.extra)}</td><td>${fmt(x.remaining)}</td></tr>`,
      ),
  );
  return rows.length
    ? `<details><summary>月度下推记录（${rows.length}）</summary><div class="scroll"><table>
    <thead><tr><th>时间 / 经办人</th><th>操作 / 编号</th><th>月份</th><th>需求量</th><th>已下推</th><th>追加变动</th><th>当前追加</th><th>未下推</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table></div></details>`
    : "";
}
function monthlyDelivery() {
  const orders = d.orders
    .filter(
      (o) =>
        o.kind === kinds[0] &&
        o.granularity === "month" &&
        o.status !== "已取消",
    )
    .sort((a, b) => b.rawPeriod.localeCompare(a.rawPeriod));
  if (!orders.length) return "";
  return `<section class="tone-card box erp"><div class="between"><h2>月度需求下推</h2>${allow("batch") ? btn("批量下推交付", "matrix", "primary") : ""}</div>
  <p>按需求月份和订单行统计。超出需求量的部分自动追加，调整或取消批次后重新计算。下推数量包含尚未发货的批次。</p>
  <div class="scroll"><table><thead><tr><th>需求月份</th><th>客户 / 件号</th><th>需求编号</th><th>需求量</th><th>已下推</th><th>追加</th><th>未下推</th><th>操作</th></tr></thead><tbody>
  ${orders
    .map(
      (
        o,
      ) => `<tr><td>${esc(o.rawPeriod)}</td><td>${esc(o.customer)} / ${esc(o.part)}</td>
  <td>${btn(esc(o.id), "demand:" + o.id, "flat")}</td><td>${fmt(o.qty)} ${esc(o.unit)}</td><td>${fmt(o.allocated)}</td>
  <td>${o.extra ? tag(fmt(o.extra), "purple") : "0"}</td><td>${fmt(o.balance)}</td>
  <td>${o.pendingChange ? "变更待确认" : allow("batch") ? act("batch", o.id, "mini", o.balance ? "下推交付" : "追加交付") : ""}</td></tr>`,
    )
    .join("")}
  </tbody></table></div></section>`;
}
function deliveryGuide() {
  const readyOrders = d.orders.filter(
    (o) =>
      o.status !== "已取消" &&
      o.kind === kinds[0] &&
      o.granularity !== "month" &&
      o.balance > 0 &&
      !o.pendingChange,
  );
  if (!readyOrders.length) return "";
  const qty = readyOrders.reduce((n, o) => n + o.balance, 0);
  return (
    '<section class="tone-card box erp"><div class="between"><div class="row"><h2>待分解客户需求</h2>' +
    tag(readyOrders.length + " 笔 · " + fmt(qty) + " 件", "purple") +
    "</div>" +
    btn(
      "去客户需求拆批",
      "focus:1",
      allow("batch") ? "mini" : "flat",
      ArrowRight,
    ) +
    "</div><p>当期正式订单确认件号映射且无待确认冲突后，即可按到货时间与收货点分解至交付计划。</p></section>"
  );
}
function planPackStatus(p) {
  return p?.packStatus || "待配料";
}
function planPackBadge(p) {
  const st = planPackStatus(p);
  const titleParts = [];
  if (p?.packRef) titleParts.push("单号 " + p.packRef);
  if (p?.packedBy) titleParts.push(p.packedBy);
  if (p?.packedAt) titleParts.push(beijing(p.packedAt));
  const titleAttr = titleParts.length ? ` title="${esc(titleParts.join(" · "))}"` : "";
  if (p.cancelledAt && st !== "已配料") return "—";
  if (st === "已配料") {
    return `<span class="tone-badge tag green plan-pack-pill is-packed" data-tone="success"${titleAttr}>✓ 已配料</span>`;
  }
  if (st === "待拣料") {
    return `<span class="tone-badge tag orange plan-pack-pill is-picking" data-tone="warning"${titleAttr}>待拣料</span>`;
  }
  return `<span class="tone-badge tag blue plan-pack-pill" data-tone="info">待配料</span>`;
}
function getFilteredPlansForView(matrix = false) {
  return plans.filter((p) => {
    if (matrix && p.cancelledAt) return false;
    if (filter === "cancelled") return !!p.cancelledAt;
    if (p.cancelledAt && planPackFilter) return false;
    if (filter === "pending" && !p.left) return false;
    if (planPackFilter && planPackStatus(p) !== planPackFilter) return false;
    return true;
  });
}
const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
function shiftIsoDate(iso, deltaDays) {
  const ms = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}
function weekdayShort(iso) {
  const ms = Date.parse(iso + "T00:00:00Z");
  return Number.isFinite(ms) ? WEEKDAYS_ZH[new Date(ms).getUTCDay()] : "";
}
function isWeekendIso(iso) {
  const ms = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(ms)) return false;
  const d = new Date(ms).getUTCDay();
  return d === 0 || d === 6;
}
function mountPlanCalendar(root) {
  const input = root.querySelector('[name="startDate"]');
  const today = input.value;
  let month = today.slice(0, 7);
  const dates = new Set([today]);
  let multi = false;
  let touched = false;
  const button = (attr, label) =>
    `<button type="button" ${attr}>${label}</button>`;
  root.insertAdjacentHTML(
    "beforeend",
    `<div class="between plan-date-heading"><span>开工日期</span>
      <strong aria-live="polite"></strong></div>
    <div class="plan-month">
      <div class="between">
        <b aria-live="polite"></b>
        <div class="plan-month-nav">
          ${button('data-multi aria-pressed="false"', "多选日期")}
          ${button('data-clear-days hidden', "清空")}
          ${button('data-step="-1" aria-label="上个月"', icon(ChevronLeft, 16))}
          ${button('data-step="1" aria-label="下个月"', icon(ChevronRight, 16))}
        </div>
      </div>
      <div class="plan-week" aria-hidden="true">${[..."一二三四五六日"].map((x) => `<span>${x}</span>`).join("")}</div>
      <div class="plan-days" role="group" aria-label="选择开工日期"></div>
    </div>
    <div class="plan-shortcuts">${["今天", "明天", "后天"]
      .map((label, i) =>
        button(`data-shortcut="${shiftIsoDate(today, i)}"`, label),
      )
      .join("")}</div>`,
  );
  const grid = root.querySelector(".plan-days");
  function draw(focusDate) {
    const first = month + "-01";
    const offset = (new Date(first).getUTCDay() + 6) % 7;
    const selected = input.value;
    root.querySelector("strong").textContent =
      multi ? (dates.size ? `已选 ${dates.size} 天` : "请点选开工日")
        : selected.replaceAll("-", "/") + " · " + weekdayShort(selected);
    root.querySelector("[data-multi]").setAttribute("aria-pressed", String(multi));
    root.querySelector("[data-clear-days]").hidden = !multi;
    root.querySelector(".plan-month b").textContent =
      month.replace("-", " 年 ") + " 月";
    const tabDay = focusDate || (selected.startsWith(month) ? selected : first);
    grid.innerHTML = Array.from({ length: 42 }, (_, i) => {
      const iso = shiftIsoDate(first, i - offset);
      const classes = [
        iso.startsWith(month) ? "" : "outside",
        isWeekendIso(iso) ? "weekend" : "",
      ].join(" ");
      return button(
        `class="${classes}" data-date="${iso}" aria-label="${iso} ${weekdayShort(iso)}"
        aria-pressed="${dates.has(iso)}" ${iso === today ? 'aria-current="date"' : ""}
        tabindex="${iso === tabDay ? 0 : -1}"`,
        Number(iso.slice(-2)),
      );
    }).join("");
    for (const b of root.querySelectorAll("[data-shortcut]"))
      b.setAttribute("aria-pressed", String(dates.has(b.dataset.shortcut)));
    if (focusDate)
      grid.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  }
  root.onclick = (e) => {
    const target = e.target.closest("button");
    if (!target) return;
    const { date, step, shortcut } = target.dataset;
    if (step) {
      const d = new Date(month + "-01");
      d.setUTCMonth(d.getUTCMonth() + Number(step));
      month = d.toISOString().slice(0, 7);
    } else {
      if (target.hasAttribute("data-multi")) {
        multi = !multi;
        if (multi && !touched) dates.clear();
        if (!multi) {
          const keep = input.value || today;
          dates.clear();
          dates.add(keep);
          month = keep.slice(0, 7);
        }
      } else if (target.hasAttribute("data-clear-days")) {
        dates.clear();
      } else {
        touched = true;
        const iso = date || shortcut;
        if (!multi) dates.clear();
        if (dates.has(iso)) dates.delete(iso);
        else dates.add(iso);
        month = iso.slice(0, 7);
      }
      input.value = [...dates].at(-1) || "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    draw(date);
  };
  grid.onkeydown = (e) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
      e.key
    ];
    if (!delta || !e.target.dataset.date) return;
    e.preventDefault();
    const focusDate = shiftIsoDate(e.target.dataset.date, delta);
    month = focusDate.slice(0, 7);
    draw(focusDate);
  };
  draw();
  return () => [...dates].sort();
}

function findProductBoxDen(planOrProd) {
  if (!Array.isArray(productBomRows) || !productBomRows.length || !planOrProd)
    return 0;
  const skuU = String(planOrProd.sku || "").trim().toUpperCase();
  const proj = String(planOrProd.project || "").trim();
  const matched = productBomRows.filter((r) => {
    const den = Number(r.denominator);
    if (!Number.isFinite(den) || den <= 1) return false;
    if (skuU && String(r.sku || "").trim().toUpperCase() !== skuU) return false;
    if (proj && String(r.project || "").trim() !== proj) return false;
    return true;
  });
  if (!matched.length) return 0;
  const dens = matched.map((r) => Number(r.denominator)).sort((a, b) => a - b);
  return dens[0] || 0;
}
function buildMatrixDates(rowsData) {
  const planDates = [
    ...new Set(rowsData.map((p) => p.startDate || p.due).filter(Boolean)),
  ].sort();
  if (planMatrixSpan === "compact") return planDates;

  const set = new Set(planDates);
  const today = day();
  let start = today;
  let end = shiftIsoDate(today, 9);

  if (periodMode === "日" && periodDay) {
    start = periodDay;
    end = periodDay;
  } else if (periodMode === "周" && periodDay) {
    const ms = Date.parse(periodDay + "T00:00:00Z");
    const dow = new Date(ms).getUTCDay() || 7;
    start = shiftIsoDate(periodDay, 1 - dow);
    end = shiftIsoDate(start, 6);
  } else if (periodMode === "月" && periodDay) {
    const [y, m] = periodDay.split("-").map(Number);
    start = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
    end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  } else {
    const minPlan = planDates[0] || today;
    const maxPlan = planDates[planDates.length - 1] || today;
    const lowCandidate = shiftIsoDate(today, -1);
    start = minPlan < lowCandidate ? minPlan : lowCandidate;
    const highCandidate = shiftIsoDate(today, 9);
    end = maxPlan > highCandidate ? maxPlan : highCandidate;
  }

  let cur = start;
  let guard = 0;
  while (cur <= end && guard < 31) {
    set.add(cur);
    cur = shiftIsoDate(cur, 1);
    guard++;
  }
  return [...set].sort();
}
function renderPlanMatrix() {
  const rowsData = getFilteredPlansForView(true);
  const dates = buildMatrixDates(rowsData);
  const prodGroups = new Map();
  for (const p of rowsData) {
    const gk = JSON.stringify([p.project || "", p.sku || "", p.productName || ""]);
    let g = prodGroups.get(gk);
    if (!g) {
      g = {
        key: gk,
        project: p.project || "—",
        sku: p.sku || "",
        customerCode: p.customerCode || "",
        productName: p.productName || p.sku || "未命名产品",
        site: p.site || "",
        byDate: new Map(),
        totalQty: 0,
        doneQty: 0,
        packedCount: 0,
        planCount: 0,
      };
      prodGroups.set(gk, g);
    }
    const dt = p.startDate || p.due || "";
    const cellList = g.byDate.get(dt) || [];
    cellList.push(p);
    g.byDate.set(dt, cellList);
    g.totalQty += p.qty || 0;
    g.doneQty += p.done || 0;
    g.planCount += 1;
    if (planPackStatus(p) === "已配料") g.packedCount += 1;
  }
  const prodRows = [...prodGroups.values()].sort(
    (a, b) =>
      a.project.localeCompare(b.project, "zh-CN") ||
      a.productName.localeCompare(b.productName, "zh-CN") ||
      a.sku.localeCompare(b.sku, "zh-CN"),
  );
  const packedTotal = rowsData.filter((p) => planPackStatus(p) === "已配料").length;
  const pickTotal = rowsData.filter((p) => planPackStatus(p) === "待拣料").length;
  const pendingTotal = rowsData.length - packedTotal - pickTotal;
  const canRevise = allow("revise");
  const canAdd = allow("plan");
  const today = day();

  const headerBar =
    '<section class="tone-card table pm-card">' +
    '<div class="between wrap bar pm-head-bar">' +
    '<div class="row wrap" style="gap:10px">' +
    "<h2>生产计划矩阵表</h2>" +
    '<div class="pm-stat-pills">' +
    `<span class="pm-stat is-packed">✓ 已配料 <b>${packedTotal}</b></span>` +
    `<span class="pm-stat is-picking">待拣料 <b>${pickTotal}</b></span>` +
    `<span class="pm-stat is-pending">待配料 <b>${pendingTotal}</b></span>` +
    "</div></div>" +
    '<div class="row wrap" style="gap:8px">' +
    '<div class="switch tone-segmented" role="group" aria-label="计划视图">' +
    btn("列表视图", "planLayout:table", planLayout !== "matrix" ? "selected" : "") +
    btn("矩阵视图", "planLayout:matrix", planLayout === "matrix" ? "selected" : "") +
    "</div>" +
    btn("导出 CSV", "exportPlanMatrix", "", Download) +
    "</div></div>" +
    '<div class="between wrap pm-subbar">' +
    '<div class="row wrap" style="gap:8px">' +
    '<div class="switch tone-segmented pm-span-switch" role="group" aria-label="日历跨度">' +
    btn("连续日历", "planMatrixSpan:continuous", planMatrixSpan === "continuous" ? "selected" : "") +
    btn("仅计划日", "planMatrixSpan:compact", planMatrixSpan === "compact" ? "selected" : "") +
    "</div>" +
    '<select class="tone-input" id="planPackFilter" aria-label="配料状态">' +
    opt("", "全部状态", planPackFilter) +
    opt("已配料", "已配料", planPackFilter) +
    opt("待拣料", "待拣料", planPackFilter) +
    opt("待配料", "待配料", planPackFilter) +
    "</select>" +
    '<select class="tone-input" id="mode" aria-label="日期范围">' +
    opt("", "全部日期", periodMode) +
    ["日", "周", "月"].map((v) => opt(v, "按" + v, periodMode)).join("") +
    '</select><input class="tone-input" type="date" id="date" value="' +
    periodDay +
    '" ' +
    (!periodMode ? "disabled" : "") +
    ">" +
    "</div>" +
    '<input class="tone-input pm-search" id="search" type="search" aria-label="搜索矩阵产品" placeholder="搜项目 / 产品 / 编码" value="' +
    esc(q) +
    '">' +
    "</div>" +
    '<div class="plan-matrix-legend">' +
    '<span class="pm-leg is-packed"><i></i>已配料</span>' +
    '<span class="pm-leg is-picking"><i></i>待拣料</span>' +
    '<span class="pm-leg is-pending"><i></i>待配料</span>' +
    `<span class="pm-drag-hint" id="pmDragHint">${
      canRevise
        ? "拖拽卡片可跨日期改期 · 点击卡片快速改数量/日期" + (canAdd ? " · 点击空格新增排产" : "")
        : "点击卡片查看生产计划详情"
    }</span>` +
    "</div>";

  if (!prodRows.length || !dates.length) {
    return (
      headerBar +
      '<div id="noResults" class="empty tone-empty-well">当前筛选条件下暂无生产计划' +
      (filter || planPackFilter || periodMode ? btn("重置筛选", "reset", "flat") : "") +
      "</div></section>"
    );
  }

  const colStats = dates.map((dt) => {
    const list = rowsData.filter((p) => (p.startDate || p.due) === dt);
    return {
      dt,
      qty: list.reduce((n, p) => n + (p.qty || 0), 0),
      count: list.length,
      packed: list.filter((p) => planPackStatus(p) === "已配料").length,
    };
  });

  const bodyRows = prodRows
    .map((g) => {
      const searchStr = `${g.project} ${g.productName} ${g.sku} ${g.site}`;
      const cells = dates
        .map((dt) => {
          const list = g.byDate.get(dt) || [];
          const weekend = isWeekendIso(dt);
          const isToday = dt === today;
          const cellAttrs = `data-pm-cell="1" data-pm-row-key="${esc(g.key)}" data-pm-date="${esc(dt)}" data-pm-project="${esc(g.project === "—" ? "" : g.project)}" data-pm-sku="${esc(g.sku)}" data-pm-name="${esc(g.productName)}" data-pm-customer="${esc(g.customerCode)}" data-pm-site="${esc(g.site)}"`;
          if (!list.length) {
            return (
              `<td class="pm-cell pm-empty ${weekend ? "is-weekend" : ""} ${isToday ? "is-today" : ""}" ${cellAttrs}>` +
              (canAdd
                ? `<button type="button" class="pm-add-btn" data-pm-quick-add="1" aria-label="在 ${esc(dt)} 为 ${esc(g.productName)} 新增排产" title="点击在此日期新增排产">＋</button>`
                : "") +
              `</td>`
            );
          }
          const allPacked = list.every((p) => planPackStatus(p) === "已配料");
          const anyPicking = list.some((p) => planPackStatus(p) === "待拣料");
          const cellClass = allPacked
            ? "is-packed"
            : anyPicking
              ? "is-picking"
              : "is-pending";
          const inner = list
            .map((p) => {
              const st = planPackStatus(p);
              const editable = canRevise && p.done < p.qty;
              const donePct = p.qty > 0 ? Math.min(100, Math.round((p.done / p.qty) * 100)) : 0;
              const isFlash = planMatrixFlashId && planMatrixFlashId === p.id;
              const badge =
                st === "已配料"
                  ? '<span class="pm-badge is-packed">✓ 已配料</span>'
                  : st === "待拣料"
                    ? '<span class="pm-badge is-picking">待拣料</span>'
                    : '<span class="pm-badge is-pending">待配料</span>';
              const metaTitle = [
                p.id,
                `开工日 ${dt}`,
                `计划 ${fmt(p.qty)} / 完工 ${fmt(p.done)}`,
                st,
                p.packRef ? `单号 ${p.packRef}` : "",
                p.packedBy ? `配料人 ${p.packedBy}` : "",
                editable ? "点击修改 · 拖拽改期" : "已全部完工",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                `<button type="button" class="pm-chip ${st === "已配料" ? "is-packed" : st === "待拣料" ? "is-picking" : ""} ${editable ? "is-editable" : "is-locked"} ${isFlash ? "pm-flash" : ""}" ` +
                `${editable ? 'draggable="true"' : ""} ` +
                `data-pm-plan-id="${esc(p.id)}" data-pm-row-key="${esc(g.key)}" data-pm-date="${esc(dt)}" ` +
                `aria-label="${esc(metaTitle)}" title="${esc(metaTitle)}">` +
                `<span class="pm-chip-top"><b>${fmt(p.qty)}</b>${editable ? '<i class="pm-grip" aria-hidden="true">⋮⋮</i>' : ""}</span>` +
                badge +
                `<span class="pm-chip-foot"><small class="mono">${esc(p.id)}</small>${p.done > 0 ? `<small>${donePct}%</small>` : ""}</span>` +
                (p.done > 0
                  ? `<span class="pm-mini-bar"><i style="width:${donePct}%"></i></span>`
                  : "") +
                `</button>`
              );
            })
            .join("");
          return `<td class="pm-cell ${cellClass} ${weekend ? "is-weekend" : ""} ${isToday ? "is-today" : ""}" ${cellAttrs}>${inner}</td>`;
        })
        .join("");
      return (
        `<tr data-pm-row-key="${esc(g.key)}" data-search="${esc(searchStr)}">` +
        `<th class="pm-sticky-col"><div class="cell-primary"><b>${esc(g.productName)}</b><small>${esc(g.project)}${g.sku ? " · " + esc(g.sku) : ""}</small></div></th>` +
        cells +
        `<td class="pm-sum-col num-col"><b>${fmt(g.totalQty)}</b><small>${g.packedCount}/${g.planCount} 已配</small></td>` +
        `</tr>`
      );
    })
    .join("");

  const footCells = colStats
    .map(
      (c) =>
        `<td class="num-col ${isWeekendIso(c.dt) ? "is-weekend" : ""} ${c.dt === today ? "is-today" : ""}"><b>${c.qty ? fmt(c.qty) : "—"}</b>${c.count ? `<small>${c.packed}/${c.count} 已配</small>` : '<small class="muted">—</small>'}</td>`,
    )
    .join("");

  const grandQty = rowsData.reduce((n, p) => n + (p.qty || 0), 0);
  return (
    headerBar +
    '<div class="scroll plan-matrix-wrap"><table class="plan-matrix" id="planMatrixTable"><thead><tr>' +
    '<th class="pm-sticky-col">项目 / 产品</th>' +
    dates
      .map(
        (dt) =>
          `<th class="pm-date-col ${isWeekendIso(dt) ? "is-weekend" : ""} ${dt === today ? "is-today" : ""}" data-pm-col-date="${esc(dt)}">` +
          `<span class="pm-wk">${weekdayShort(dt)}</span>` +
          `<b>${esc(dt.slice(5))}</b>` +
          (dt === today ? '<span class="pm-today-pill">今天</span>' : "") +
          `</th>`,
      )
      .join("") +
    '<th class="pm-sum-col num-col">合计</th></tr></thead><tbody>' +
    bodyRows +
    `<tr class="plan-matrix-sum-row"><th class="pm-sticky-col">当日合计</th>${footCells}<td class="pm-sum-col num-col"><b>${fmt(grandQty)}</b><small>${packedTotal}/${rowsData.length} 已配</small></td></tr>` +
    '</tbody></table></div><div id="noResults" class="empty tone-empty-well">无匹配产品行</div></section>'
  );
}
function attachPlanMatrixInteractions() {
  const table = $("#planMatrixTable");
  if (!table) return;
  const hintEl = $("#pmDragHint");
  const defaultHint = hintEl?.textContent || "";

  if (planMatrixFlashId) {
    const flashed = table.querySelector(`[data-pm-plan-id="${CSS.escape(planMatrixFlashId)}"]`);
    if (flashed) flashed.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
    setTimeout(() => {
      planMatrixFlashId = "";
    }, 900);
  }

  let dragState = null;
  let lastDragEndAt = 0;

  const clearDragStyles = () => {
    table.classList.remove("is-drag-active");
    table.querySelectorAll(".is-dragging,.pm-drop-row,.pm-drop-hover").forEach((el) => {
      el.classList.remove("is-dragging", "pm-drop-row", "pm-drop-hover");
    });
    if (hintEl) {
      hintEl.classList.remove("is-active");
      hintEl.textContent = defaultHint;
    }
  };

  table.addEventListener("dragstart", (e) => {
    const chip = e.target.closest('.pm-chip[draggable="true"]');
    if (!chip) return;
    const planId = chip.dataset.pmPlanId;
    const rowKey = chip.dataset.pmRowKey;
    const fromDate = chip.dataset.pmDate;
    const plan = d.plans.find((x) => x.id === planId);
    if (!plan || !allow("revise") || plan.done >= plan.qty) {
      e.preventDefault();
      return;
    }
    if (activeMatrixPopoverCleanup) {
      activeMatrixPopoverCleanup();
      activeMatrixPopoverCleanup = null;
    }
    dragState = { planId, rowKey, fromDate, plan };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", planId);
    chip.classList.add("is-dragging");
    table.classList.add("is-drag-active");
    table.querySelectorAll(`tr[data-pm-row-key="${CSS.escape(rowKey)}"] td[data-pm-cell]`).forEach((td) => {
      if (td.dataset.pmDate !== fromDate) td.classList.add("pm-drop-row");
    });
    if (hintEl) {
      hintEl.classList.add("is-active");
      hintEl.textContent = `正在拖拽 ${plan.id}（${fromDate.slice(5)} · ${fmt(plan.qty)} 件）→ 释放到目标日期列改期`;
    }
  });

  table.addEventListener("dragend", () => {
    lastDragEndAt = Date.now();
    dragState = null;
    clearDragStyles();
  });

  table.addEventListener("dragover", (e) => {
    if (!dragState) return;
    const cell = e.target.closest("td[data-pm-cell]");
    if (!cell) return;
    const targetDate = cell.dataset.pmDate;
    if (!targetDate || targetDate === dragState.fromDate) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    table.querySelectorAll(".pm-drop-hover").forEach((el) => el.classList.remove("pm-drop-hover"));
    cell.classList.add("pm-drop-hover");
    if (hintEl) {
      hintEl.textContent = `释放将 ${dragState.planId} 从 ${dragState.fromDate.slice(5)} 移至 ${targetDate.slice(5)}（${weekdayShort(targetDate)}）`;
    }
  });

  table.addEventListener("dragleave", (e) => {
    const cell = e.target.closest("td[data-pm-cell]");
    if (cell && !cell.contains(e.relatedTarget)) {
      cell.classList.remove("pm-drop-hover");
    }
  });

  table.addEventListener("drop", async (e) => {
    if (!dragState) return;
    const cell = e.target.closest("td[data-pm-cell]");
    if (!cell) return;
    const targetDate = cell.dataset.pmDate;
    const { planId, fromDate, plan } = dragState;
    clearDragStyles();
    dragState = null;
    lastDragEndAt = Date.now();
    if (!targetDate || targetDate === fromDate) return;
    e.preventDefault();

    planMatrixFlashId = planId;
    pendingMatrixUndo = {
      message: `已将 ${planId} 改期：${fromDate.slice(5)} → ${targetDate.slice(5)}`,
      undoPayload: {
        type: "revise",
        id: planId,
        startDate: fromDate,
        ref: "撤销拖拽改期",
      },
    };
    try {
      await sync({
        type: "revise",
        id: planId,
        startDate: targetDate,
        ref: "矩阵拖拽改期",
      });
    } catch (err) {
      pendingMatrixUndo = null;
      planMatrixFlashId = "";
      toast("改期失败：" + (err?.message || "请重试"), { type: "error" });
    }
  });

  table.addEventListener("click", (e) => {
    if (Date.now() - lastDragEndAt < 180) return;
    const chip = e.target.closest(".pm-chip");
    if (chip) {
      const plan = d.plans.find((x) => x.id === chip.dataset.pmPlanId);
      if (!plan) return;
      if (allow("revise") && plan.done < plan.qty) {
        openMatrixEditPopover(chip, plan);
      } else {
        command("production", plan.id);
      }
      return;
    }
    const addBtn = e.target.closest("[data-pm-quick-add]");
    if (addBtn && allow("plan")) {
      const cell = addBtn.closest("td[data-pm-cell]");
      if (cell) {
        openMatrixAddPopover(cell, {
          project: cell.dataset.pmProject || "",
          sku: cell.dataset.pmSku || "",
          productName: cell.dataset.pmName || "",
          customerCode: cell.dataset.pmCustomer || "",
          site: cell.dataset.pmSite || "",
        }, cell.dataset.pmDate);
      }
    }
  });
}
function placePopoverNear(pop, anchorEl) {
  const rect = anchorEl.getBoundingClientRect();
  const pw = pop.offsetWidth || 310;
  const ph = pop.offsetHeight || 290;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = rect.right + 10;
  if (left + pw > vw - 12) left = rect.left - pw - 10;
  if (left < 12) left = Math.max(12, Math.min(vw - pw - 12, rect.left));
  let top = rect.top;
  if (top + ph > vh - 12) top = Math.max(12, vh - ph - 12);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}
function mountMatrixPopover(anchorEl, innerHtml, onSetup) {
  if (activeMatrixPopoverCleanup) {
    activeMatrixPopoverCleanup();
    activeMatrixPopoverCleanup = null;
  }
  const backdrop = document.createElement("div");
  backdrop.className = "pm-popover-backdrop";
  const pop = document.createElement("div");
  pop.className = "pm-popover tone-card tone-glass-floating";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-modal", "true");
  pop.innerHTML = innerHtml;
  document.body.append(backdrop, pop);
  anchorEl.classList.add("is-editing");
  placePopoverNear(pop, anchorEl);

  const close = () => {
    anchorEl.classList.remove("is-editing");
    backdrop.remove();
    pop.remove();
    document.removeEventListener("keydown", onKey);
    if (activeMatrixPopoverCleanup === close) activeMatrixPopoverCleanup = null;
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
    }
  };
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  activeMatrixPopoverCleanup = close;
  onSetup(pop, close);
}
function openMatrixEditPopover(chipEl, plan) {
  const curDate = plan.startDate || plan.due || day();
  const minQty = Math.max(1, plan.done || 0);
  const boxDen = findProductBoxDen(plan);
  const isPacked = planPackStatus(plan) === "已配料";

  const html =
    `<form class="pm-pop-form">` +
    `<div class="between" style="gap:8px">` +
    `<div><b class="mono" style="font-size:13px">${esc(plan.id)}</b><div class="pm-pop-sub">${esc(plan.project ? plan.project + " · " : "")}${esc(plan.productName)}</div></div>` +
    `${planPackBadge(plan)}` +
    `</div>` +
    `<div class="pm-pop-progress">已完工 <b>${fmt(plan.done)}</b> / 计划 <b>${fmt(plan.qty)}</b> 件 · 待产 <b>${fmt(plan.left)}</b> 件</div>` +
    `<label class="tone-field">开工日期<input class="tone-input" type="date" name="startDate" value="${esc(curDate)}" required></label>` +
    `<div class="pm-quick-row">` +
    `<button type="button" class="pm-qbtn" data-shift="-1">-1天</button>` +
    `<button type="button" class="pm-qbtn" data-shift="today">今天</button>` +
    `<button type="button" class="pm-qbtn" data-shift="1">+1天</button>` +
    `<button type="button" class="pm-qbtn" data-shift="7">+7天</button>` +
    `</div>` +
    `<label class="tone-field">计划数量（≥ ${fmt(minQty)}）<div class="tone-input-group"><input class="tone-input" type="number" name="qty" min="${minQty}" max="10000000" step="1" value="${esc(plan.qty)}" required><span class="tone-input-group-addon">件</span></div></label>` +
    `<div class="pm-quick-row">` +
    `<button type="button" class="pm-qbtn" data-delta="-50">-50</button>` +
    `<button type="button" class="pm-qbtn" data-delta="50">+50</button>` +
    `<button type="button" class="pm-qbtn" data-delta="100">+100</button>` +
    (boxDen > 1
      ? `<button type="button" class="pm-qbtn is-accent" data-round-box="${boxDen}">凑整箱(${boxDen})</button>`
      : "") +
    `</div>` +
    (plan.issues.some((r) => r.remaining)
      ? '<div class="pm-pop-sub">已领物料不会自动回库。减量后请在「详情 → 生产退料」核对余料。</div>' : "") +
    (isPacked
      ? `<label class="pm-pop-check" id="pmResetPackWrap" hidden><input type="checkbox" name="resetPackStatus" value="1"> <span>重置为「待配料」，保留已领余料（增量时自动重置）</span></label>`
      : "") +
    `<label class="tone-field">调整备注（选填）<input class="tone-input" type="text" name="ref" maxlength="80" placeholder="矩阵排产调整"></label>` +
    `<div class="pm-pop-err tone-field-error" role="alert"></div>` +
    `<div class="between pm-pop-foot">` +
    `<div class="row" style="gap:4px">` +
    `<button type="button" class="tone-btn flat" data-variant="ghost" data-open-detail>详情</button>` +
    (allow("cancelPlan") && plan.left > 0
      ? '<button type="button" class="tone-btn flat" data-variant="ghost" data-cancel-plan>取消计划</button>'
      : "") +
    (!isPacked && plan.left > 0
      ? `<button type="button" class="tone-btn flat" data-variant="ghost" data-go-pack>去配料</button>`
      : "") +
    `</div>` +
    `<div class="row" style="gap:6px">` +
    `<button type="button" class="tone-btn" data-variant="secondary" data-pop-cancel>关闭</button>` +
    `<button type="submit" class="tone-btn primary" data-variant="primary">保存修改</button>` +
    `</div></div>` +
    `</form>`;

  mountMatrixPopover(chipEl, html, (pop, close) => {
    const form = pop.querySelector("form");
    const dateInp = form.querySelector('[name="startDate"]');
    const qtyInp = form.querySelector('[name="qty"]');
    const refInp = form.querySelector('[name="ref"]');
    const resetWrap = form.querySelector("#pmResetPackWrap");
    const errEl = form.querySelector(".pm-pop-err");
    const submitBtn = form.querySelector('[type="submit"]');

    const syncResetHint = () => {
      if (!resetWrap) return;
      const nextQ = Number(qtyInp.value);
      const nextHidden = !(Number.isFinite(nextQ) && nextQ !== plan.qty);
      if (resetWrap.hidden !== nextHidden) {
        resetWrap.hidden = nextHidden;
        placePopoverNear(pop, chipEl);
      }
    };
    qtyInp.addEventListener("input", syncResetHint);
    qtyInp.focus();
    qtyInp.select();

    form.querySelectorAll("[data-shift]").forEach((b) => {
      b.onclick = () => {
        const v = b.dataset.shift;
        dateInp.value = v === "today" ? day() : shiftIsoDate(dateInp.value || curDate, Number(v));
      };
    });
    form.querySelectorAll("[data-delta]").forEach((b) => {
      b.onclick = () => {
        const next = Math.max(minQty, (Number(qtyInp.value) || plan.qty) + Number(b.dataset.delta));
        qtyInp.value = String(next);
        syncResetHint();
      };
    });
    const roundBtn = form.querySelector("[data-round-box]");
    if (roundBtn) {
      roundBtn.onclick = () => {
        const den = Number(roundBtn.dataset.roundBox);
        const cur = Math.max(minQty, Number(qtyInp.value) || plan.qty);
        const rem = cur % den;
        qtyInp.value = String(rem === 0 ? cur + den : cur + (den - rem));
        syncResetHint();
      };
    }
    form.querySelector("[data-pop-cancel]").onclick = close;
    form.querySelector("[data-open-detail]").onclick = () => {
      close();
      command("production", plan.id);
    };
    form.querySelector("[data-cancel-plan]")?.addEventListener("click", () => {
      close();
      command("cancelPlan", plan.id);
    });
    const goPack = form.querySelector("[data-go-pack]");
    if (goPack) {
      goPack.onclick = () => {
        close();
        bomTab = "pack";
        collapsedNav.delete(9);
        go(9);
      };
    }

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.textContent = "";
      const nextDate = dateInp.value;
      const nextQty = Number(qtyInp.value);
      if (!nextDate) {
        errEl.textContent = "请选择有效的开工日期";
        return;
      }
      if (!Number.isInteger(nextQty) || nextQty < minQty || nextQty > 1e7) {
        errEl.textContent = `计划数量须为 ${minQty} 至 10000000 的整数`;
        return;
      }
      const resetPack = Boolean(form.querySelector('[name="resetPackStatus"]')?.checked);
      if (nextDate === curDate && nextQty === plan.qty && !resetPack) {
        close();
        return;
      }
      setBtnLoading(submitBtn, true, "保存修改");
      const changes = [];
      if (nextDate !== curDate) changes.push(`${curDate.slice(5)}→${nextDate.slice(5)}`);
      if (nextQty !== plan.qty) changes.push(`${fmt(plan.qty)}→${fmt(nextQty)}件`);
      if (resetPack) changes.push("重置待配料");

      planMatrixFlashId = plan.id;
      pendingMatrixUndo = {
        message: `已更新 ${plan.id}（${changes.join("，")}）`,
        undoPayload: !resetPack
          ? {
              type: "revise",
              id: plan.id,
              startDate: curDate,
              qty: plan.qty,
              ref: "撤销矩阵修改",
            }
          : null,
      };
      try {
        await sync({
          type: "revise",
          id: plan.id,
          startDate: nextDate,
          qty: nextQty,
          resetPackStatus: resetPack,
          ref: refInp.value.trim() || "矩阵快捷调整",
        });
        close();
      } catch (err) {
        pendingMatrixUndo = null;
        planMatrixFlashId = "";
        errEl.textContent = err?.message || "保存失败，请重试";
        setBtnLoading(submitBtn, false, "保存修改");
      }
    });
  });
}
function openMatrixAddPopover(cellEl, prod, targetDate) {
  const boxDen = findProductBoxDen(prod);
  const siteList = [...new Set([...s.items.map((i) => i.site), prod.site].filter(Boolean))];
  const html =
    `<form class="pm-pop-form">` +
    `<div><b style="font-size:13px">＋ 新增排产 · ${esc(targetDate)}（${weekdayShort(targetDate)}）</b>` +
    `<div class="pm-pop-sub">${esc(prod.project ? prod.project + " · " : "")}${esc(prod.productName)}${prod.sku ? " · " + esc(prod.sku) : ""}</div></div>` +
    `<label class="tone-field">计划数量<div class="tone-input-group"><input class="tone-input" type="number" name="qty" min="1" max="10000000" step="1" placeholder="输入正整数" required><span class="tone-input-group-addon">件</span></div></label>` +
    `<div class="pm-quick-row">` +
    `<button type="button" class="pm-qbtn" data-set="100">100</button>` +
    `<button type="button" class="pm-qbtn" data-set="300">300</button>` +
    `<button type="button" class="pm-qbtn" data-set="500">500</button>` +
    (boxDen > 1
      ? `<button type="button" class="pm-qbtn is-accent" data-set="${boxDen}">1箱(${boxDen})</button>`
      : `<button type="button" class="pm-qbtn" data-set="1000">1000</button>`) +
    `</div>` +
    (siteList.length
      ? `<label class="tone-field">生产仓库<select class="tone-input" name="site">${siteList
          .map((v) => opt(v, v, prod.site || siteList[0]))
          .join("")}</select></label>`
      : "") +
    `<div class="pm-pop-err tone-field-error" role="alert"></div>` +
    `<div class="between pm-pop-foot"><span></span><div class="row" style="gap:6px">` +
    `<button type="button" class="tone-btn" data-variant="secondary" data-pop-cancel>关闭</button>` +
    `<button type="submit" class="tone-btn primary" data-variant="primary">新增排产</button>` +
    `</div></div></form>`;

  mountMatrixPopover(cellEl, html, (pop, close) => {
    const form = pop.querySelector("form");
    const qtyInp = form.querySelector('[name="qty"]');
    const errEl = form.querySelector(".pm-pop-err");
    const submitBtn = form.querySelector('[type="submit"]');
    qtyInp.focus();

    form.querySelectorAll("[data-set]").forEach((b) => {
      b.onclick = () => {
        qtyInp.value = b.dataset.set;
        qtyInp.focus();
      };
    });
    form.querySelector("[data-pop-cancel]").onclick = close;
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.textContent = "";
      const qty = Number(qtyInp.value);
      if (!Number.isInteger(qty) || qty < 1 || qty > 1e7) {
        errEl.textContent = "请输入 1 至 10000000 的整数数量";
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "新增中…";
      const planId = "PP-" + Date.now().toString().slice(-6);
      planMatrixFlashId = planId;
      try {
        await sync({
          type: "plan",
          id: planId,
          project: prod.project,
          productName: prod.productName,
          customerCode: prod.customerCode,
          sku: prod.sku,
          site: form.querySelector('[name="site"]')?.value || prod.site || "",
          qty,
          startDate: targetDate,
        });
        close();
      } catch (err) {
        planMatrixFlashId = "";
        errEl.textContent = err?.message || "新增失败，请重试";
        submitBtn.disabled = false;
        submitBtn.textContent = "新增排产";
      }
    });
  });
}
function exportPlanMatrixCsv() {
  const rowsData = getFilteredPlansForView(true);
  const dates = [...new Set(rowsData.map((p) => p.startDate || p.due).filter(Boolean))].sort();
  const prodGroups = new Map();
  for (const p of rowsData) {
    const gk = JSON.stringify([p.project || "", p.sku || "", p.productName || ""]);
    if (!prodGroups.has(gk)) {
      prodGroups.set(gk, {
        project: p.project || "",
        productName: p.productName || "",
        sku: p.sku || "",
        byDate: new Map(),
      });
    }
    const dt = p.startDate || p.due || "";
    const list = prodGroups.get(gk).byDate.get(dt) || [];
    list.push(p);
    prodGroups.get(gk).byDate.set(dt, list);
  }
  const head = ["项目", "产品名称", "产品编码", ...dates, "合计数量"];
  const body = [...prodGroups.values()].map((g) => {
    let sum = 0;
    const cols = dates.map((dt) => {
      const list = g.byDate.get(dt) || [];
      if (!list.length) return "";
      return list
        .map((p) => {
          sum += p.qty || 0;
          return `${p.qty}(${planPackStatus(p)})`;
        })
        .join(" / ");
    });
    return [g.project, g.productName, g.sku, ...cols, sum];
  });
  const csv = [head, ...body]
    .map((r) => r.map(csvCellSafe).join(","))
    .join("\r\n");
  download(`生产计划矩阵表-${day()}.csv`, "\uFEFF" + csv, "text/csv;charset=utf-8");
  toast(`已导出 ${body.length} 行矩阵数据`);
}
function openPackagingPickModal(pendingPlans, totals) {
  const siteName = totals[0]?.sites[0] || "";
  const unlinked = totals.filter((t) => !t.linked);
  show(
    "下发包装领料单（推送至 PDA）",
    notice(
      `将为以下 <b>${pendingPlans.length}</b> 张生产计划合并生成包装领料单并推送至 PDA；仓库逐项拣完消单后，系统自动在生产计划矩阵表标识 <b>「已配料」</b>。`,
    ) +
      (unlinked.length
        ? notice(
            `⚠️ 以下包材尚未在库存管理建档：<b>${esc(unlinked.map((u) => u.code).join("、"))}</b>。请先建档，或改用「确认发料 / 已配料」。`,
          )
        : "") +
      detail(
        ["领料仓库", siteName || "未关联"],
        ["关联计划", pendingPlans.map((p) => p.id).join("、")],
        ["包装物料", `${totals.length} 种`],
      ) +
      optField(
        "领料单说明",
        "title",
        "text",
        `包装配料 · ${pendingPlans.length} 张计划`,
        'placeholder="如：包装组早班领料"',
      ),
    (a) =>
      sync({
        type: "whPickCreate",
        scope: "packaging",
        site: siteName,
        planIds: pendingPlans.map((p) => p.id),
        title: a.title,
      }),
    "确认下发至 PDA",
  );
}
function openDirectPackagingIssueModal(pendingPlans, totals) {
  const shortages = totals.filter((t) => t.linked && t.shortage > 0);
  const unlinked = totals.filter((t) => !t.linked);
  show(
    "确认包装发料并标识「已配料」",
    notice(
      `确认发出包装物料后，所选 <b>${pendingPlans.length}</b> 张生产计划将立即在列表及生产计划矩阵表中标识为 <b>「已配料」</b>。`,
    ) +
      (shortages.length
        ? notice(
            `⚠️ 存在 <b>${shortages.length}</b> 项包材当前台账库存不足（${esc(shortages.slice(0, 4).map((x) => `${x.code} 缺 ${fmt(x.shortage)}`).join("；"))}），如需强行扣至 0 并标识已配料请勾选下方选项。`,
          )
        : "") +
      (unlinked.length
        ? notice(
            `ℹ️ 有 <b>${unlinked.length}</b> 项包材未在库存管理建档（${esc(unlinked.slice(0, 4).map((x) => x.code).join("、"))}），发料时将跳过扣减。`,
          )
        : "") +
      detail(
        ["关联计划", pendingPlans.map((p) => p.id).join("、")],
        ["汇总包材", `${totals.length} 种`],
      ) +
      optField("发料单号 / 备注（选填）", "ref", "text", "", 'placeholder="留空自动生成 PG- 单号"') +
      '<label class="row" style="gap:8px;font-size:13px"><input type="checkbox" name="deductStock" value="1" checked> 同步扣减库存台账与库位库存并记入出库流水</label>' +
      (shortages.length
        ? '<label class="row" style="gap:8px;font-size:13px"><input type="checkbox" name="allowShortage" value="1"> 允许库存不足时扣至 0 并完成配料标识</label>'
        : ""),
    (a) =>
      sync({
        type: "packIssue",
        planIds: pendingPlans.map((p) => p.id),
        ref: a.ref || "",
        deductStock: Boolean(a.deductStock),
        allowShortage: Boolean(a.allowShortage),
      }),
    "确认发料并标识已配料",
  );
}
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
    const mappingText = (o) =>
      o.deliverableMappings.length
        ? "<small>" +
          esc(
            o.deliverableMappings[0].sku +
              " · " +
              o.deliverableMappings[0].site +
              (o.deliverableMappings.length > 1
                ? " 等 " + o.deliverableMappings.length + " 方案"
                : ""),
          ) +
          "</small>"
        : "<small>待映射编码</small>";
    if (demandTab === "net") {
      heads = "客户与件号 类型 原始期间 有效数量 已冲抵 归属上级 净未转单 状态";
      const grouped = new Map();
      for (const o of orders) {
        if (o.status === "已取消" && !o.offsetIn && !o.offsetOut) continue;
        const gk = JSON.stringify([o.customer, o.part]);
        if (!grouped.has(gk)) grouped.set(gk, []);
        grouped.get(gk).push(o);
      }
      rows = [];
      for (const list of grouped.values()) {
        list.sort(
          (a, b) =>
            [kinds[1], kinds[0], kinds[2], kinds[3]].indexOf(a.kind) -
              [kinds[1], kinds[0], kinds[2], kinds[3]].indexOf(b.kind) ||
            a.period.localeCompare(b.period),
        );
        for (const o of list) {
          const tier =
            [kinds[1], kinds[0], kinds[2], kinds[3]].indexOf(o.kind) + 1;
          rows.push([
            "demand:" + o.id,
            esc(o.customer + " · " + o.part) +
              "<small>" +
              esc(o.id) +
              "</small>",
            tag(o.kind, o.kind === kinds[0] ? "purple" : "blue"),
            esc(o.rawPeriod),
            fmt(o.qty),
            fmt(o.offsetOut),
            fmt(o.offsetIn),
            tag(
              fmt(o.netQty),
              o.offsetMismatch ? "orange" : o.netQty ? "purple" : "green",
            ),
            demandBadge(o),
            "tier-" + tier,
          ]);
        }
      }
    } else {
      heads =
        "需求编号 类型与版本 客户与项目 件号与映射 原始期间 有效数量 未分批/净需求 状态 负责人";
      rows = orders
        .filter((o) =>
          demandTab === "conflict"
            ? Boolean(o.pendingChange)
            : !filter ||
              (o.status !== "已取消" && o.kind === kinds[0] && o.balance),
        )
        .map((o) => [
          "demand:" + o.id,
          esc(o.id),
          tag(o.kind, o.kind === kinds[0] ? "purple" : "blue") +
            "<small>v" +
            o.rev +
            " · " +
            esc(o.source) +
            "</small>",
          esc(o.customer) +
            (o.project || o.customerSite
              ? "<small>" +
                esc([o.project, o.customerSite].filter(Boolean).join(" · ")) +
                "</small>"
              : ""),
          esc(o.part) + mappingText(o),
          esc(o.rawPeriod) +
            (o.rawPeriod !== o.period
              ? "<small>" + o.period + "~" + o.periodEnd + "</small>"
              : ""),
          fmt(o.qty),
          o.kind === kinds[0]
            ? fmt(o.balance) + "<small>净 " + fmt(o.netQty) + "</small>"
            : "净 " + fmt(o.netQty),
          demandBadge(o),
          esc(o.owner),
        ]);
    }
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
    heads = "计划单号 项目名称 产品 数量 开工日 完工进度 齐套可做 包装配料 负责人";
    rows = getFilteredPlansForView().map((p) => [
      "production:" + p.id,
      esc(p.id),
      esc(p.project || "—"),
      esc(p.productName) + (p.sku ? " <small>" + esc(p.sku) + "</small>" : ""),
      fmt(p.qty),
      p.startDate || p.due,
      progress(p.done, p.qty),
      p.cancelledAt ? tag("已取消 " + fmt(p.cancelledQty) + " 件", "red") : !p.left
        ? tag("已完成", "green")
        : p.unlinked
          ? tag("待关联仓库", "orange")
          : !p.parts.length
            ? tag("无 BOM", "red")
            : tag(fmt(p.ready), p.ready < p.left ? "orange" : "green"),
      planPackBadge(p),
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
        esc(m.material?.name || m.name || m.sku) +
          (m.isBox ? " <small>整箱取整</small>" : "") +
          (!m.material
            ? ' <small class="inv-delta-neg">待建档</small>'
            : ""),
        esc(m.materialSite || m.p.site),
        m.material ? m.material.lead + " 天" : "—",
        fmt(m.need) + (m.unit ? " " + esc(m.unit) : ""),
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
  } else if (p === 6) {
    ({ heads, rows } = warehouseRows({ s, whTab, site, esc, fmt, tag }));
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
  const subTitle = currentSubMeta().label || pages[p];
  return (
    (p === 1 && !short && !demandTab ? demandVisualHeader() : "") +
    (p === 2 && !short ? monthlyDelivery() + deliveryGuide() : "") +
    (p === 5 ? inventoryStatus() : "") +
    (p === 6 ? warehouseStatus({ s, site, fmt }) : "") +
    '<section class="tone-card box table"><div class="between bar"><h2>' +
    (short
      ? "交付跟进"
      : esc(subTitle) + ' <small id="count" aria-live="polite"></small>') +
    "</h2>" +
    (short
      ? btn("查看全部 " + icon(ArrowRight, 15), "go:2", "flat")
      : '<div class="row">' +
        (p === 1 && !demandTab
          ? '<div class="switch tone-segmented" role="group" aria-label="需求视图">' +
            btn(
              "看板视图",
              "demandView:board",
              demandView === "board" ? "selected" : "",
            ) +
            btn(
              "明细表格",
              "demandView:table",
              demandView === "table" ? "selected" : "",
            ) +
            "</div>"
          : "") +
        (p === 3
          ? '<div class="switch tone-segmented" role="group" aria-label="计划视图">' +
            btn("列表视图", "planLayout:table", planLayout !== "matrix" ? "selected" : "") +
            btn("矩阵视图", "planLayout:matrix", planLayout === "matrix" ? "selected" : "") +
            "</div>" +
            '<select class="tone-input" id="planPackFilter" aria-label="配料状态" ' + (filter === "cancelled" ? "disabled" : "") + '>' +
            opt("", "全部配料状态", planPackFilter) +
            opt("已配料", "已配料", planPackFilter) +
            opt("待拣料", "待拣料", planPackFilter) +
            opt("待配料", "待配料", planPackFilter) +
            "</select>"
          : "") +
        (p === 6
          ? btn("打印库位标签", "whLabel:all", "", Printer) +
            act("whMove", "", "", "库位移动")
          : "") +
        (p === 1
          ? '<select class="tone-input" id="demandProject" aria-label="项目名称">' +
            opt("", "全部项目", demandProject) +
            [
              ...new Set(
                [
                  ...(s.customerInfos || []).map((c) => c.project),
                  ...d.orders.map((o) => o.project),
                ].filter(Boolean),
              ),
            ]
              .map((v) => opt(v, v, demandProject))
              .join("") +
            "</select>" +
            '<select class="tone-input" id="demandKind" aria-label="需求类型">' +
            opt("", "全部类型", demandKind) +
            kinds.map((k) => opt(k, k, demandKind)).join("") +
            "</select>"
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
      ? '<div class="tabs tone-tabs-list" role="tablist" aria-label="交付队列">' +
        queues
          .map(([key, label, test]) =>
            btn(
              label + " <b>" + batches.filter(test).length + "</b>",
              "queue:" + key,
              "tone-tabs-trigger" + (queue === key ? " selected" : ""),
            ).replace("<button ", `<button role="tab" aria-selected="${queue === key}" `),
          )
          .join("") +
        "</div>"
      : "") +
    (p === 1 && !short && !demandTab && demandView === "board"
      ? demandBoardHtml(orders) +
        '<div id="noResults" class="empty tone-empty-well">' +
        (orders.length || filter || periodMode || demandKind || demandProject
          ? "暂无匹配记录" + btn("重置筛选", "reset", "flat")
          : "当前暂无数据") +
        "</div>"
      : '<div class="scroll"><table><thead><tr>' +
        heads
          .split(" ")
          .map((h) => "<th>" + h + "</th>")
          .join("") +
        "<th></th></tr></thead><tbody>" +
        rows
          .map((row) => {
            const [a, ...restCells] = row;
            const rowClass =
              p === 1 && demandTab === "net" ? restCells.pop() : "";
            return (
              "<tr " +
              (rowClass ? 'class="' + rowClass + '" ' : "") +
              (a ? 'tabindex="0" data-a="' + esc(a) + '"' : "") +
              ">" +
              restCells
                .map(
                  (v, i) =>
                    '<td data-label="' +
                    heads.split(" ")[i] +
                    '">' +
                    v +
                    "</td>",
                )
                .join("") +
              "<td>" +
              (a && p !== 2 ? icon(ChevronRight, 15) : "") +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table>" +
        (short
          ? rows.length
            ? ""
            : '<div class="empty tone-empty-well">当前分类暂无批次</div>'
          : '<div id="noResults" class="empty tone-empty-well">' +
            (rows.length || filter || periodMode || demandKind || demandProject
              ? "暂无匹配记录" + btn("重置筛选", "reset", "flat")
              : "当前暂无数据") +
            "</div>") +
        "</div>") +
    "</section>"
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
const optField = (t, n, type = "text", v = "", extra = "") =>
  '<label class="tone-field">' +
  t +
  '<input class="tone-input" name="' +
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
const unitField = (t, n, v = "", min = 1, unit = "件", step = 1) =>
  '<label class="tone-field">' +
  t +
  '<div class="tone-input-group"><input class="tone-input" required name="' +
  n +
  '" type="number" value="' +
  esc(v) +
  '" min="' +
  min +
  '" step="' +
  step +
  '"><span class="tone-input-group-addon">' +
  esc(unit) +
  "</span></div></label>";
const segRadio = (n, items, checkedVal, extra = "") =>
  '<div class="seg-control tone-segmented full" role="radiogroup" ' +
  extra +
  ">" +
  items
    .map(
      ([v, label]) =>
        '<label><input type="radio" name="' +
        n +
        '" value="' +
        esc(v) +
        '"' +
        (String(v) === String(checkedVal) ? " checked" : "") +
        ">" +
        esc(label) +
        "</label>",
    )
    .join("") +
  "</div>";
const fileField = (t, n, accept, hint = "点击或拖拽文件到此处") =>
  '<div class="tone-field"><span class="tone-label">' +
  esc(t) +
  '</span><div class="tone-dropzone">' +
  '<input required name="' +
  n +
  '" type="file" accept="' +
  esc(accept) +
  '" aria-label="' +
  esc(t) +
  '">' +
  '<span class="tone-dropzone-title">' +
  esc(hint) +
  '</span><span class="tone-dropzone-meta" data-file-meta>支持格式：' +
  esc(accept) +
  "</span></div></div>";
const fmtFileSize = (bytes) =>
  bytes >= 1048576
    ? (bytes / 1048576).toFixed(2) + " MB"
    : bytes >= 1024
      ? (bytes / 1024).toFixed(1) + " KB"
      : bytes + " B";
function setupDropzones(root) {
  for (const zone of root.querySelectorAll(".tone-dropzone")) {
    const input = zone.querySelector('input[type="file"]');
    const title = zone.querySelector(".tone-dropzone-title");
    const meta = zone.querySelector("[data-file-meta]");
    if (!input) continue;
    const defaultTitle = title?.textContent || "";
    const defaultMeta = meta?.textContent || "";
    const syncFileUi = () => {
      const f = input.files?.[0];
      zone.classList.toggle("has-file", Boolean(f));
      if (f) {
        if (title) title.textContent = f.name;
        if (meta) meta.textContent = fmtFileSize(f.size) + " · 点击或拖入可更换";
      } else {
        if (title) title.textContent = defaultTitle;
        if (meta) meta.textContent = defaultMeta;
      }
    };
    input.addEventListener("change", syncFileUi);
    for (const ev of ["dragenter", "dragover"]) {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.add("is-dragover");
      });
    }
    for (const ev of ["dragleave", "drop"]) {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.remove("is-dragover");
      });
    }
    zone.addEventListener("drop", (e) => {
      const files = e.dataTransfer?.files;
      if (files?.length) {
        try {
          input.files = files;
        } catch {}
        syncFileUi();
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  }
}
const periodMeta = {
  day: { label: "日", type: "date", ph: "YYYY-MM-DD" },
  month: { label: "月", type: "month", ph: "YYYY-MM" },
  week: { label: "周", type: "week", ph: "YYYY-Www" },
};
const detectGranularity = (raw, fallback = "month") =>
  /^\d{4}-\d\d-\d\d$/.test(raw || "")
    ? "day"
    : /^\d{4}-[Ww]\d\d$/.test(raw || "")
      ? "week"
      : /^\d{4}-\d\d$/.test(raw || "")
        ? "month"
        : fallback;
const periodPickerHtml = (idPrefix, label, initialRaw, allowed = ["day", "month", "week"]) => {
  const g = allowed.includes(detectGranularity(initialRaw, allowed[0]))
    ? detectGranularity(initialRaw, allowed[0])
    : allowed[0];
  return (
    '<div class="tone-field period-picker" id="' +
    idPrefix +
    'Wrap">' +
    '<span class="tone-label">' +
    esc(label) +
    "</span>" +
    '<div class="period-picker-row">' +
    '<div class="seg-control tone-segmented" role="radiogroup" aria-label="期间粒度">' +
    ["day", "month", "week"]
      .map(
        (k) =>
          '<label><input type="radio" name="' +
          idPrefix +
          'Gran" value="' +
          k +
          '"' +
          (k === g ? " checked" : "") +
          (allowed.includes(k) ? "" : " disabled") +
          ">" +
          periodMeta[k].label +
          "</label>",
      )
      .join("") +
    "</div>" +
    '<input class="tone-input" type="' +
    periodMeta[g].type +
    '" id="' +
    idPrefix +
    'Control" value="' +
    esc(initialRaw || "") +
    '" placeholder="' +
    periodMeta[g].ph +
    '" required>' +
    "</div>" +
    '<input type="hidden" name="rawPeriod" id="' +
    idPrefix +
    'Hidden" value="' +
    esc(initialRaw || "") +
    '">' +
    '<span class="period-preview" id="' +
    idPrefix +
    'Preview" aria-live="polite"></span>' +
    "</div>"
  );
};
function bindPeriodPicker(idPrefix, initialRaw = "") {
  const wrap = $("#" + idPrefix + "Wrap");
  if (!wrap) return null;
  const ctrl = $("#" + idPrefix + "Control");
  const hidden = $("#" + idPrefix + "Hidden");
  const preview = $("#" + idPrefix + "Preview");
  const radios = [...wrap.querySelectorAll('input[type="radio"]')];
  const defaultFor = (g) =>
    g === "day"
      ? day()
      : g === "week"
        ? isoWeekPeriod(Date.now() + 28800000 + 7 * 86400000)
        : monthKey();
  const updatePreview = () => {
    const val = String(ctrl.value || "").trim();
    hidden.value = val;
    if (!val) {
      preview.textContent = "";
      preview.classList.remove("is-error");
      ctrl.removeAttribute("aria-invalid");
      return;
    }
    try {
      const p = parsePeriod(val);
      preview.textContent =
        p.granularity === "day"
          ? "交付日期：" + p.period
          : "覆盖区间：" + p.period + " ~ " + p.periodEnd;
      preview.classList.remove("is-error");
      ctrl.removeAttribute("aria-invalid");
    } catch (err) {
      preview.textContent = err.message;
      preview.classList.add("is-error");
      ctrl.setAttribute("aria-invalid", "true");
    }
  };
  const setGranularity = (g, nextVal) => {
    const m = periodMeta[g] || periodMeta.month;
    for (const r of radios) r.checked = r.value === g;
    ctrl.type = m.type;
    ctrl.placeholder = m.ph;
    if (nextVal !== undefined) ctrl.value = nextVal;
    else if (detectGranularity(ctrl.value, "") !== g)
      ctrl.value = defaultFor(g);
    updatePreview();
  };
  const setAllowed = (allowed, suggested) => {
    for (const r of radios) r.disabled = !allowed.includes(r.value);
    const cur = radios.find((r) => r.checked)?.value;
    const nextG =
      suggested && allowed.includes(detectGranularity(suggested, allowed[0]))
        ? detectGranularity(suggested, allowed[0])
        : allowed.includes(cur)
          ? cur
          : allowed[0];
    setGranularity(nextG, suggested);
  };
  for (const r of radios) {
    r.onchange = () => {
      if (r.checked) setGranularity(r.value);
    };
  }
  ctrl.oninput = updatePreview;
  ctrl.onchange = updatePreview;
  if (initialRaw) hidden.value = initialRaw;
  updatePreview();
  return { setGranularity, setAllowed, updatePreview };
}
const notice = (html) => '<div class="notice tone-callout" role="note">' + html + "</div>";
const detail = (...rows) =>
  '<dl class="notice tone-descriptions">' +
  rows
    .map(([k, v]) => `<dt>${k}</dt><dd class="tone-tabular">${esc(v)}</dd>`)
    .join("") +
  "</dl>";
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
    if (event.isComposing || !["ArrowDown", "Enter"].includes(event.key))
      return;
    event.preventDefault();
    picker.focus();
    picker.showPicker?.();
  };
}
const choose = (mappings = [], selectedIdx = -1) => {
  const rank = new Map();
  mappings.forEach((m, index) => rank.set(key(m.site, m.sku), { m, index }));
  const sorted = s.items
    .map((item, idx) => ({
      item,
      idx,
      match: rank.get(key(item.site, item.sku)),
    }))
    .sort((a, b) => {
      if (Boolean(a.match) !== Boolean(b.match)) return a.match ? -1 : 1;
      if (a.match && b.match) return a.match.index - b.match.index;
      return a.idx - b.idx;
    });
  return (
    (s.items.length > 8
      ? '<label class="tone-field"><span class="between">筛选物料<small id="matchCount" role="status">' +
        s.items.length +
        ' 项</small></span><input class="tone-input" type="search" id="itemFilter" placeholder="仓库、内部编码或名称" autocomplete="off"></label>'
      : "") +
    select(
      "确认适用的仓库与内部编码",
      "idx",
      '<option value="" disabled ' +
        (selectedIdx < 0 ? "selected" : "") +
        ">请选择物料</option>" +
        sorted
          .map(({ item, idx, match }) => {
            const prefix = match
              ? match.m.deliverable
                ? `[推荐·${match.m.scheme}] `
                : `[不可交付·${match.m.scheme}] `
              : "";
            return opt(
              idx,
              prefix + item.site + " / " + item.sku + " " + item.name,
              selectedIdx,
            );
          })
          .join(""),
    )
  );
};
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
        reviseDemand: "保存变更",
        customerInfo: "保存客户信息",
        plan: "保存计划",
        reviseBatch: "保存批次调整",
        offsetDemand: "确认冲抵",
        partMapping: "保存映射",
      }[type],
    );
  switch (type) {
    case "order": {
      const profiles = s.customerInfos || [];
      if (!profiles.length) {
        return show(
          "请先维护客户信息",
          notice(
            "尚未维护客户信息（客户名称、项目、客户基地、客户件号、收货点）。请先建档后再新增需求。",
          ) +
            (allow("customerInfo")
              ? btn("维护客户信息", "customers", "primary", Building2)
              : ""),
        );
      }
      const makeDemandId = (k) => {
        const prefix =
          k === kinds[0]
            ? "PO"
            : k === kinds[1]
              ? "FC"
              : k === kinds[2]
                ? "WK"
                : "DY";
        return prefix + "-" + Date.now().toString().slice(-7);
      };
      const firstInfo = profiles[0];
      let autoId = makeDemandId(kinds[0]);
      edit(
        '<div class="notice tone-callout" id="orderPeriodHint">新增需求只需确认客户件号、需求数量、需求类型与时间；客户名称、项目、基地、收货点将自动带出。</div>' +
          (profiles.length > 8
            ? '<label class="tone-field"><span class="between">筛选客户件号<small id="ciMatchCount" role="status">' +
              profiles.length +
              ' 项</small></span><input class="tone-input" type="search" id="ciFilter" placeholder="客户名称、项目、基地或件号" autocomplete="off"></label>'
            : "") +
          select(
            "客户件号（自动带出客户与项目信息）",
            "customerInfoId",
            profiles
              .map((c) =>
                opt(
                  c.id,
                  c.part +
                    " · " +
                    c.customer +
                    (c.project ? " / " + c.project : "") +
                    (c.customerSite ? " / " + c.customerSite : "") +
                    (c.dest ? " → " + c.dest : ""),
                ),
              )
              .join(""),
          ) +
          '<div class="notice tone-callout" id="customerInfoPreview"></div>' +
          pair(
            select("需求类型", "kind", kinds.map((k) => opt(k, k)).join("")),
            unitField("需求数量", "qty", "", 1, "件"),
          ) +
          periodPickerHtml("orderPeriod", "需求期间", monthKey(), ["day", "month"]) +
          pair(
            select(
              "需求来源（已默认）",
              "source",
              demandSources
                .map((v) =>
                  opt(v, v, firstInfo.defaultSource || demandSources[0]),
                )
                .join(""),
            ),
            field("需求编号（自动生成，可改）", "id", "text", autoId),
          ),
        (a) => ({ rows: [{ ...a, owner: s.user.name }] }),
      );
      const infoSelect = modal.querySelector("[name=customerInfoId]");
      const previewEl = $("#customerInfoPreview");
      const kindSelect = modal.querySelector("[name=kind]");
      const sourceSelect = modal.querySelector("[name=source]");
      const idInput = modal.querySelector("[name=id]");
      const hintEl = $("#orderPeriodHint");
      const picker = bindPeriodPicker("orderPeriod", monthKey());
      const renderInfoPreview = () => {
        const info = profiles.find((c) => c.id === infoSelect.value);
        if (!info) {
          previewEl.textContent = "请选择已维护的客户件号";
          return;
        }
        previewEl.innerHTML =
          "<b>已匹配客户信息</b><br>" +
          esc(
            "客户：" +
              info.customer +
              " · 项目：" +
              (info.project || "—") +
              " · 基地：" +
              (info.customerSite || "—") +
              " · 收货点：" +
              (info.dest || "—"),
          );
        if (info.defaultSource && demandSources.includes(info.defaultSource))
          sourceSelect.value = info.defaultSource;
      };
      infoSelect.onchange = renderInfoPreview;
      renderInfoPreview();
      if ($("#ciFilter")) {
        const ciInput = $("#ciFilter");
        const allOptions = Array.from(infoSelect.options);
        ciInput.oninput = () => {
          const terms = ciInput.value.trim().toLowerCase().split(/\s+/);
          const matches = allOptions.filter((item) =>
            terms.every((term) => item.text.toLowerCase().includes(term)),
          );
          const cur = infoSelect.value;
          infoSelect.replaceChildren(...matches);
          if (matches.some((item) => item.value === cur))
            infoSelect.value = cur;
          $("#ciMatchCount").textContent = matches.length + " 项";
          renderInfoPreview();
        };
      }
      const defaultsByKind = {
        [kinds[0]]: [
          monthKey(),
          ["day", "month"],
          "当期正式订单，保存并映射编码后可分解至交付计划（可选日或月）",
        ],
        [kinds[1]]: [
          monthKey(1),
          ["month"],
          "未来 3 个月月度预测（请选择月份，如 " +
            monthKey(1) +
            " ~ " +
            monthKey(3) +
            "）",
        ],
        [kinds[2]]: [
          isoWeekPeriod(Date.now() + 28800000 + 7 * 86400000),
          ["week"],
          "周滚动计划须选择 ISO 周次（如 " +
            isoWeekPeriod(Date.now() + 28800000 + 7 * 86400000) +
            "）",
        ],
        [kinds[3]]: [day(), ["day"], "每日要货须选择具体日期"],
      };
      let lastAutoPeriod = defaultsByKind[kinds[0]][0];
      kindSelect.onchange = () => {
        const [suggested, allowed, hint] = defaultsByKind[kindSelect.value] || [
          day(),
          ["day", "month", "week"],
          "",
        ];
        hintEl.textContent = hint;
        const curVal = $("#orderPeriodHidden")?.value || "";
        const nextVal = !curVal || curVal === lastAutoPeriod ? suggested : undefined;
        picker?.setAllowed(allowed, nextVal);
        lastAutoPeriod = suggested;
        const nextId = makeDemandId(kindSelect.value);
        if (!idInput.value || idInput.value === autoId) {
          idInput.value = nextId;
        }
        autoId = nextId;
      };
      return;
    }
    case "demand": {
      const parentOffsets = (s.demandOffsets || []).filter(
        (x) => x.parentId === id,
      );
      const childOffsets = (s.demandOffsets || []).filter(
        (x) => x.childId === id,
      );
      const linkedBatches = d.batches.filter((b) => b.po === id);
      return show(
        esc(o.id),
        (o.pendingChange
          ? '<div class="notice warn tone-alert" data-tone="warning"><b>待确认变更（' +
            esc(o.pendingChange.op) +
            "）</b><br>当前有效：" +
            fmt(o.qty) +
            " 件（" +
            esc(o.rawPeriod) +
            "）→ 新版建议：" +
            fmt(o.pendingChange.qty) +
            " 件（" +
            esc(o.pendingChange.rawPeriod) +
            "）<br>" +
            o.pendingChange.conflicts.map(esc).join("<br>") +
            "</div>" +
            (allow("confirmDemand")
              ? '<div class="row">' +
                btn("确认变更生效", "confirmApply:" + id, "primary") +
                btn("驳回新版", "confirmReject:" + id) +
                "</div>"
              : "")
          : "") +
          detail(
            ["类型 / 版本", o.kind + " · v" + o.rev + "（" + o.source + "）"],
            ["状态", o.status + (o.cancelReason ? " · " + o.cancelReason : "")],
            ["客户与项目", o.customer + (o.project ? " · " + o.project : "")],
            ...(o.customerSite ? [["客户基地", o.customerSite]] : []),
            ["客户件号", o.part],
            [
              "原始期间",
              o.rawPeriod +
                (o.rawPeriod !== o.period
                  ? "（" + o.period + " ~ " + o.periodEnd + "）"
                  : ""),
            ],
            [
              "有效数量 / 净未转单",
              fmt(o.qty) + " / " + fmt(o.netQty) + " " + o.unit,
            ],
            ...(o.kind === kinds[0]
              ? [
                  [
                    "已分批 / 剩余可分",
                    fmt(o.allocated) + " / " + fmt(o.balance) + " " + o.unit,
                  ],
                ]
              : []),
            ...(o.dest ? [["默认收货点", o.dest]] : []),
            ["负责人", o.owner],
          ) +
          notice(
            "<b>客户件号内部编码映射</b><br>" +
              (o.mappings.length
                ? o.mappings
                    .map(
                      (m) =>
                        esc(m.site + " / " + m.sku + " · " + m.scheme) +
                        " · " +
                        (m.deliverable ? "可交付" : "不可交付/过期") +
                        (m.canProduce ? "" : "（仅消耗库存）"),
                    )
                    .join("<br>")
                : "尚未配置映射（分批时需由技术维护或人工确认）"),
          ) +
          (parentOffsets.length || childOffsets.length
            ? notice(
                "<b>需求层级冲抵关系</b><br>" +
                  [
                    ...childOffsets.map(
                      (x) =>
                        "归属上级 " +
                        esc(x.parentId) +
                        " · 冲抵 " +
                        fmt(x.qty) +
                        " 件" +
                        (allow("offsetDemand")
                          ? " " + btn("解除", "unlinkOffset:" + x.id, "flat")
                          : ""),
                    ),
                    ...parentOffsets.map(
                      (x) =>
                        "被下级 " +
                        esc(x.childId) +
                        " 冲抵 " +
                        fmt(x.qty) +
                        " 件" +
                        (allow("offsetDemand")
                          ? " " + btn("解除", "unlinkOffset:" + x.id, "flat")
                          : ""),
                    ),
                  ].join("<br>"),
              )
            : "") +
          (o.status !== "已取消" && allow("offsetDemand")
            ? act("offsetDemand", id, "", "关联上级冲抵")
            : "") +
          (o.status !== "已取消" && !o.pendingChange && allow("reviseDemand")
            ? act("reviseDemand", id, "", "变更 / 取消需求")
            : "") +
          deliveryHistory(id) +
          linkedBatches
            .map(
              (b) =>
                '<div class="between">' +
                btn(
                  when(b) +
                    " · " +
                    fmt(b.qty) +
                    " 件（已发 " +
                    fmt(b.sent) +
                    "）",
                  "delivery:" + b.id,
                ) +
                (allow("reviseBatch")
                  ? btn("调整", "reviseBatch:" + b.id, "flat")
                  : "") +
                "</div>",
            )
            .join("") +
          (o.kind === kinds[0] &&
          o.status !== "已取消" &&
          (o.balance || o.granularity === "month")
            ? o.pendingChange
              ? notice(
                  "当前有待确认变更，请先确认生效或驳回新版后，再分解至交付计划。",
                )
              : act(
                  "batch",
                  id,
                  "primary",
                  o.balance
                    ? "下推交付（剩余 " + fmt(o.balance) + " 件）"
                    : "追加交付",
                )
            : ""),
      );
    }
    case "batch": {
      if (!s.items.length) return show("请先建档", btn("打开库存管理", "go:5"));
      const preferred = o.deliverableMappings?.[0];
      const preferredIdx = preferred
        ? s.items.findIndex(
            (x) => x.site === preferred.site && x.sku === preferred.sku,
          )
        : -1;
      return edit(
        notice(
          esc(
            o.id +
              " · " +
              o.customer +
              " · " +
              o.part +
              "（" +
              o.rawPeriod +
              "）",
          ) +
            "<br>有效总量 " +
            fmt(o.qty) +
            " 件，已分批 " +
            fmt(o.allocated) +
            " 件，剩余可分 " +
            fmt(o.balance) +
            " 件。请确认适用内部编码版本可交付。" +
            (o.granularity === "month"
              ? "<br>当前追加 " +
                fmt(o.extra) +
                " 件。超出剩余量的部分自动记为追加，归入原需求月份。"
              : ""),
        ) +
          idField("批次编号", "DL") +
          choose(o.mappings, preferredIdx) +
          field("主机厂收货地点", "dest", "text", o.dest || "") +
          field(
            "要求到货时间（北京时间）",
            "when",
            "datetime-local",
            (o.rawPeriod === monthKey() ? day() : o.period) + "T09:00",
          ) +
          number("本次下推数量", "qty", o.balance || ""),
        (a) => ({ ...skuData(a), po: id }),
      );
    }
    case "plan": {
      const renderPlanForm = (bomRows) => {
        const catalog = buildProductBomCatalog(bomRows);
        if (!catalog.projects.length) {
          return show(
            "新增生产计划",
            notice(
              "产品 BOM 数据库暂无可选的项目与产品，请先在「产品 BOM」中维护。",
            ) + btn("打开产品 BOM", "planView:bom", "primary", Boxes),
          );
        }
        const firstProject = catalog.projects[0];
        const resolveSite = (chosen) => {
          let mappedSite = chosen.site || "";
          if (!mappedSite) {
            const pm = (s.partMappings || []).find(
              (m) =>
                m.canProduce !== false &&
                (m.sku === chosen.sku ||
                  (chosen.customer_code && m.part === chosen.customer_code)),
            );
            if (pm?.site) mappedSite = pm.site;
            else {
              const skuU = String(chosen.sku || "").toUpperCase();
              const it =
                s.items.find((i) => i.sku === chosen.sku) ||
                s.items.find(
                  (i) => String(i.sku || "").toUpperCase() === skuU,
                );
              if (it?.site) mappedSite = it.site;
            }
          }
          return mappedSite;
        };
        show(
          "新增生产计划",
          '<div class="plan-create"><div class="plan-fields">' +
            select("项目名称", "project",
              catalog.projects.map(proj => opt(proj, proj, firstProject)).join("")) +
            '<div class="plan-tools"><input type="search" class="tone-input" data-plan-search aria-label="搜索产品" placeholder="搜索产品名称、编码或客户件号">' +
            '<button type="button" class="tone-btn" data-variant="secondary" data-plan-review>已填产品</button></div>' +
            '<div class="between plan-row-head"><span data-plan-count>产品</span><span data-qty-heading>计划数量（件）</span></div>' +
            '<div data-plan-list></div></div>' +
            '<section class="plan-calendar" aria-label="开工日期">' +
            `<input type="hidden" name="startDate" value="${day()}"></section></div>` +
            '<div data-plan-dates></div><div class="between wrap" data-plan-summary aria-live="polite"></div>',
          async () => {
            const rows = collect();
            if (rows.length === 1) await sync({ ...rows[0], type: "plan" });
            else await sync({ type: "planBatch", rows });
          },
          "保存计划",
        );
        const selectedDays = mountPlanCalendar(modal.querySelector(".plan-calendar"));
        const collect = mountPlanProducts(modal.querySelector("form"), {
          catalog, resolveSite, selectedDays, esc, fmt,
        });
        const form = modal.querySelector("form");
        modalDirtyCheck = () => [...form.querySelectorAll("[data-plan-qty]")].some(el => el.value.trim());
      };
      if (Array.isArray(productBomRows)) return renderPlanForm(productBomRows);
      show("新增生产计划", notice("正在加载产品 BOM 数据库…"));
      ensureProductBomRows()
        .then((rows) => renderPlanForm(rows))
        .catch((err) =>
          show(
            "新增生产计划",
            notice(esc(err.message || "加载产品 BOM 数据库失败")) +
              btn("打开产品 BOM", "planView:bom", "", Boxes),
          ),
        );
      return;
    }
    case "reviseDemand": {
      const defSource = demandSources.includes(o.source)
        ? o.source
        : demandSources[0];
      const allowedGran =
        o.kind === kinds[1]
          ? ["month"]
          : o.kind === kinds[2]
            ? ["week"]
            : o.kind === kinds[3]
              ? ["day"]
              : ["day", "month"];
      edit(
        notice(
          esc(o.id + " · " + o.kind + " · " + o.customer + " · " + o.part) +
            "<br>当前有效：" +
            fmt(o.qty) +
            " 件（" +
            esc(o.rawPeriod) +
            "）。若变更与已分批/已发数量冲突，将转入待确认冲突。",
        ) +
          '<div class="tone-field"><span class="tone-label">变更类型</span>' +
          segRadio("opType", [["update", "调整数量或期间"], ["cancel", "取消该需求"]], "update") +
          "</div>" +
          pair(
            select(
              "需求来源",
              "source",
              demandSources.map((v) => opt(v, v, defSource)).join(""),
            ),
            unitField("新数量", "qty", o.qty, 0, "件"),
          ) +
          periodPickerHtml("revPeriod", "新期间", o.rawPeriod, allowedGran) +
          optField("默认收货点（可选）", "dest", "text", o.dest || "") +
          field(
            "变更依据（SRM 单号或邮件主题）",
            "ref",
            "text",
            defSource + " 通知变更",
          ),
        (a) => ({
          id,
          source: a.source,
          cancel: a.opType === "cancel",
          qty: a.opType === "cancel" ? 0 : a.qty,
          rawPeriod: a.rawPeriod,
          dest: a.dest,
          ref: a.ref,
        }),
      );
      bindPeriodPicker("revPeriod", o.rawPeriod);
      const opRadios = [...modal.querySelectorAll('[name="opType"]')];
      const qtyInput = modal.querySelector("[name=qty]");
      for (const r of opRadios) {
        r.onchange = () => {
          const isCancel =
            opRadios.find((x) => x.checked)?.value === "cancel";
          qtyInput.disabled = isCancel;
          if (isCancel) qtyInput.value = 0;
          else if (qtyInput.value === "0") qtyInput.value = o.qty;
        };
      }
      return;
    }
    case "reviseBatch":
      return edit(
        notice(
          esc(b.id + " · " + b.order.customer + " · " + b.item.name) +
            "<br>原计划 " +
            fmt(b.qty) +
            " 件，已发 " +
            fmt(b.sent) +
            " 件。" +
            (b.order.granularity === "month"
              ? "调整后按月度需求重新计算追加和未下推量。"
              : "") +
            (b.sent === 0 ? "数量填 0 将取消该未发批次。" : ""),
        ) +
          number("新批次数量", "qty", b.qty, b.sent) +
          field("主机厂收货地点", "dest", "text", b.dest) +
          field("要求到货时间（北京时间）", "when", "datetime-local", b.when) +
          ref(),
        (a) => ({ ...a, id }),
      );
    case "offsetDemand": {
      const candidates = d.orders.filter(
        (x) =>
          x.id !== id &&
          x.status !== "已取消" &&
          x.customer === o.customer &&
          x.part === o.part &&
          demandTier(x.kind) <= demandTier(o.kind) &&
          x.qty - x.offsetOut > 0,
      );
      if (!candidates.length)
        return show(
          "暂无可关联上级需求",
          notice(
            "未找到同客户（" +
              esc(o.customer) +
              "）、同件号（" +
              esc(o.part) +
              "）且有剩余可冲抵量的需求。",
          ),
        );
      const maxChild = Math.max(1, o.qty - o.offsetIn);
      return edit(
        notice(
          "下级需求：" +
            esc(
              o.id + " · " + o.kind + " · 剩余未绑定 " + fmt(maxChild) + " 件",
            ),
        ) +
          idField("冲抵编号", "OF") +
          select(
            "选择确认包含该需求的上级需求",
            "parentId",
            candidates
              .map((p) =>
                opt(
                  p.id,
                  `${p.id} · ${p.kind} · ${p.rawPeriod}（可冲抵 ${fmt(p.qty - p.offsetOut)} 件）`,
                ),
              )
              .join(""),
          ) +
          number("冲抵数量（件）", "qty", maxChild, 1) +
          optField("确认说明（可选）", "note"),
        (a) => ({ ...a, childId: id, op: "link" }),
      );
    }
    case "customerInfo": {
      const editing =
        id && id !== "new"
          ? (s.customerInfos || []).find((c) => c.id === id)
          : null;
      const defaultId = editing?.id || "CI-" + Date.now().toString().slice(-7);
      return edit(
        field("档案编号", "id", "text", defaultId) +
          pair(
            field("客户名称", "customer", "text", editing?.customer || ""),
            optField(
              "项目（车型/平台）",
              "project",
              "text",
              editing?.project || "",
            ),
          ) +
          pair(
            optField(
              "客户基地",
              "customerSite",
              "text",
              editing?.customerSite || "",
            ),
            field("客户件号", "part", "text", editing?.part || ""),
          ) +
          pair(
            optField("默认收货点", "dest", "text", editing?.dest || ""),
            select(
              "默认需求来源",
              "defaultSource",
              demandSources
                .map((v) =>
                  opt(v, v, editing?.defaultSource || demandSources[0]),
                )
                .join(""),
            ),
          ) +
          optField("备注", "note", "text", editing?.note || ""),
        (a) => ({ ...a, op: "save" }),
      );
    }
    case "partMapping": {
      const editing =
        id && id !== "new"
          ? (s.partMappings || []).find((m) => m.id === id)
          : null;
      const selectedIdx = editing
        ? s.items.findIndex(
            (x) => x.site === editing.site && x.sku === editing.sku,
          )
        : -1;
      const custList = [
        ...new Set([
          ...(s.customerInfos || []).map((c) => c.customer),
          ...(s.partMappings || []).map((m) => m.customer),
        ].filter(Boolean)),
      ];
      const partList = [
        ...new Set([
          ...(s.customerInfos || []).map((c) => c.part),
          ...(s.partMappings || []).map((m) => m.part),
        ].filter(Boolean)),
      ];
      return edit(
        '<datalist id="mapCustList">' +
          custList.map((v) => '<option value="' + esc(v) + '"></option>').join("") +
          '</datalist><datalist id="mapPartList">' +
          partList.map((v) => '<option value="' + esc(v) + '"></option>').join("") +
          "</datalist>" +
          field(
            "映射编号",
            "id",
            "text",
            editing?.id || "PM-" + Date.now().toString().slice(-7),
            editing ? "readonly" : "",
          ) +
          pair(
            field(
              "客户（* 表示通用）",
              "customer",
              "text",
              editing?.customer || "",
              'list="mapCustList"',
            ),
            optField(
              "客户基地（可选）",
              "customerSite",
              "text",
              editing?.customerSite || "",
            ),
          ) +
          pair(
            field(
              "客户件号",
              "part",
              "text",
              editing?.part || "",
              'list="mapPartList"',
            ),
            field(
              "工程方案/版本",
              "scheme",
              "text",
              editing?.scheme || "量产主方案 V1",
            ),
          ) +
          choose([], selectedIdx) +
          pair(
            number(
              "推荐优先级（1 最高）",
              "priority",
              editing?.priority ?? 1,
              1,
            ),
            optField(
              "批准依据 / ECN 单号",
              "approvalRef",
              "text",
              editing?.approvalRef || "",
            ),
          ) +
          pair(
            optField(
              "生效起始日",
              "effectiveFrom",
              "date",
              editing?.effectiveFrom || "",
            ),
            optField(
              "生效截止日（空为长期）",
              "effectiveTo",
              "date",
              editing?.effectiveTo || "",
            ),
          ) +
          '<label class="check"><input type="checkbox" name="canDeliver" ' +
          ((editing ? editing.canDeliver : true) ? "checked" : "") +
          ">允许对外交付</label>" +
          '<label class="check"><input type="checkbox" name="canProduce" ' +
          ((editing ? editing.canProduce : true) ? "checked" : "") +
          ">允许新增生产（未勾选则仅消耗旧库存）</label>" +
          optField("备注", "note", "text", editing?.note || ""),
        (a) => ({
          ...skuData(a),
          op: "save",
          canDeliver: Boolean(a.canDeliver),
          canProduce: Boolean(a.canProduce),
        }),
      );
    }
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
          `<div class="tone-progress" data-tone="${b.received === b.qty ? "success" : b.late ? "destructive" : "info"}" role="progressbar" aria-valuenow="${b.qty ? Math.round((b.received / b.qty) * 100) : 0}" aria-valuemin="0" aria-valuemax="100" aria-label="交付签收进度"><div class="tone-progress-bar" style="width:${b.qty ? Math.min(100, Math.round((b.received / b.qty) * 100)) : 0}%"></div></div>` +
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
    case "cancelPlan": {
      if (!p?.left || !allow("cancelPlan")) return;
      const { pending, blocked } = planCancellationTasks(s, id);
      const summary = detail(
        ["生产计划", id], ["产品", p.productName],
        ["原计划 / 已完工", fmt(p.qty) + " / " + fmt(p.done)],
        ["本次取消", fmt(p.left) + " 件"],
      );
      if (blocked.length) return show("请先处理关联领料单",
        summary + notice("合并领料单可能涉及其他计划，已拣物料需要核实退料。请先与仓库核对并处理以下领料单，再取消计划。") +
        blocked.map(t => btn(esc(t.id) + (t.shared ? " · 合并领料" : "") +
          (t.picked ? " · 已有拣料" : ""), "whPick:" + t.id)).join(""));
      return show("取消生产计划", summary +
        (pending.length ? notice("同时撤销未拣料的领料单：" + esc(pending.join("、"))) : "") +
        notice("取消后释放剩余用料预占，保留完工记录。已出库物料需另行退库。客户订单和交付批次保持不变。取消后不能恢复。") +
        field("取消原因", "ref", "text", "", 'maxlength="80" placeholder="如：客户取消订单"'),
        ({ref}) => sync({type:"cancelPlan", id, ref}), "确认取消计划");
    }
    case "production":
      if (p.cancelledAt) return show(esc(id) + " · 已取消",
        detail(["项目", p.project || "—"], ["产品", p.productName], ["开工日", p.startDate || p.due],
          ["原计划 / 已完工", fmt(p.qty) + " / " + fmt(p.done)],
          ["取消数量", fmt(p.cancelledQty) + " 件"], ["取消原因", p.cancelReason],
          ["取消人", p.cancelledBy], ["取消时间", beijing(p.cancelledAt)],
          ["同步撤销领料单", p.cancelledTaskIds?.join("、") || "—"],
          ["原包装发料单", p.packRef || "—"]) +
        (p.issues.length ? btn("生产退料 / 记录", "whReturnPlan:" + p.id, allow("whReturn") ? "primary" : "") : ""));
      return show(
        esc(id),
        (p.item
          ? info(p.item)
          : detail(
              ["项目名称", p.project || "—"],
              ["产品", p.productName + (p.sku ? " / " + p.sku : "")],
              ["客户件号", p.customerCode || "—"],
            ) + notice("该计划暂未关联仓库库存，请联系技术岗或管理员在库存管理建档并匹配仓库。")) +
          detail(
            ...(p.item && p.project ? [["项目名称", p.project]] : []),
            ["开工日", p.startDate || p.due],
            ["计划 / 已完成", p.qty + " / " + p.done],
            ["当前可做", p.unlinked ? "待关联仓库" : p.ready],
            [
              "包装配料状态",
              planPackStatus(p) +
                (p.packRef ? " · " + p.packRef : "") +
                (p.packedBy ? " · " + p.packedBy : "") +
                (p.packedAt ? " · " + beijing(p.packedAt) : ""),
            ],
          ) +
          p.activeTasks.map((task) => btn("查看 / 取消领料单 " + esc(task.id), "whPick:" + task.id)).join("") +
          (p.sharedIssue ? notice("历史合并发料尚有未分配余额。请在「生产退料 / 记录」中核对余料归属，再补料或完工。") : "") +
          (p.issues.length ? btn("生产退料 / 记录", "whReturnPlan:" + p.id,
            allow("whReturn") && p.issues.some((r) => r.remaining) ? "primary" : "") : "") +
          (p.parts
            .map((m) => {
              const unitText = m.unit ? " " + esc(m.unit) : "";
              const label =
                esc(m.sku) +
                (m.name && m.name !== m.sku ? " · " + esc(m.name) : "") +
                " · 需 " +
                fmt(m.need) +
                unitText +
                (m.issued ? " · 已领未用 " + fmt(m.issued) : "") +
                (m.issued > m.need ? " · 多领 " + fmt(m.issued - m.need) : "") +
                " · 缺 " +
                fmt(m.gap) +
                (m.ruleLabel ? "（" + esc(m.ruleLabel) + "）" : "");
              return m.material
                ? btn(label, "stock:" + s.items.indexOf(m.material))
                : '<div class="notice">' +
                    label +
                    " · 库存台账待建档</div>";
            })
            .join("") ||
            (p.item ? notice("暂无 BOM，请由技术人员维护。") : "")) +
          (p.item
            ? btn("查看产出物料", "stock:" + s.items.indexOf(p.item))
            : "") +
          (p.left && !p.activeTasks.length && planPackStatus(p) === "待配料"
            ? btn("去包装配料", "navSub:bom:pack")
            : "") +
          (p.left && !p.activeTasks.length && p.parts.some((m) => m.materialSite === p.site && m.need > m.issued)
            ? act("whPickCreate", "plan:" + p.id, "", "下发领料单")
            : "") +
          (p.ready ? act("finish", id) : "") +
          (p.left ? act("revise", id, "") + act("cancelPlan", id, "danger", "取消计划") : ""),
      );
    case "revise":
      return edit(
        (p.issues.some((r) => r.remaining)
          ? notice("调整数量不会自动退料。请在生产计划详情的「生产退料」中核对余料，由仓库按实收数量入库。") : "") +
        pair(
          field("新开工日期", "startDate", "date", p.startDate || p.due),
          unitField("计划数量", "qty", p.qty, Math.max(1, p.done || 0), "件"),
        ) + optField("调整原因（选填）", "ref", "text", "", 'placeholder="如：产线调整 / 客户急单"'),
        (a) => ({
          ...a,
          id,
        }),
      );
    case "item": {
      const sites = [...new Set(s.items.map((x) => x.site).filter(Boolean))];
      return edit(
        '<datalist id="itemSitesList">' +
          sites.map((v) => '<option value="' + esc(v) + '"></option>').join("") +
          "</datalist>" +
          field(
            "工厂及仓库名称",
            "site",
            "text",
            site,
            'list="itemSitesList" placeholder="选择已有仓库或输入新仓库"',
          ) +
          pair(field("内部物料编码", "sku"), field("物料名称", "name")) +
          pair(
            unitField("台账数量", "stock", 0, 0, "件"),
            unitField("采购周期", "lead", 0, 0, "天"),
          ) +
          notice("保存后，台账数量将直接参与同仓库存分配。"),
      );
    }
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
        info(i) + unitField("采购周期", "lead", i.lead, 0, "天"),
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
          unitField("新台账数量", "stock", i.stock, 0, "件") +
          ref(),
        (a) => ({ ...a, site: i.site, sku: i.sku }),
      );
    case "bom": {
      const candidates = s.items.filter(
        (x) => x.site === i.site && x.sku !== i.sku,
      );
      const bomOpts = (selectedSku = "") =>
        '<option value="">选择子件物料</option>' +
        candidates
          .map((x) =>
            opt(x.sku, `${x.sku} · ${x.name}`, selectedSku),
          )
          .join("");
      edit(
        info(i) +
          '<div class="row-editor" id="bomEditor">' +
          '<div class="row-editor-head"><span class="tone-label">同仓子件用料</span><div class="row-editor-tools">' +
          '<button type="button" class="tone-btn flat" data-variant="ghost" id="bomPasteToggle">从表格粘贴</button>' +
          '<button type="button" class="tone-btn flat" data-variant="ghost" id="bomClearRows">清空</button>' +
          '<button type="button" class="tone-btn" data-variant="secondary" id="bomAddRow">添加子件</button>' +
          "</div></div>" +
          '<div class="row-editor-paste" id="bomPasteBox" hidden>' +
          '<textarea class="tone-input pack-textarea" id="bomPasteInput" rows="3" placeholder="每行一条：内部编码,单件用量&#10;RM-101,2"></textarea>' +
          '<div class="row"><button type="button" class="tone-btn" data-variant="secondary" id="bomPasteApply">解析并填入明细行</button></div>' +
          "</div>" +
          '<div class="row-editor-list" id="bomRows"></div>' +
          '<p class="tone-field-error row-editor-err" id="bomErr" role="alert"></p>' +
          "</div>" +
          notice("保存将替换当前清单，影响全部未完成计划。清空全部行将清除用料。"),
        () => {
          const bom = [];
          const seen = new Set();
          for (const el of modal.querySelectorAll("#bomRows .row-editor-line")) {
            const sku = el.querySelector("select")?.value?.trim() || "";
            const rawRate = el.querySelector("input[type=number]")?.value;
            const rate = Number(rawRate);
            if (!sku && !rawRate) continue;
            if (!sku) throw Error("请选择子件物料，或移除空白行");
            if (!Number.isFinite(rate) || rate <= 0)
              throw Error(`子件 ${sku} 的单件用量须大于 0`);
            if (seen.has(sku)) throw Error(`用料清单存在重复子件：${sku}`);
            seen.add(sku);
            bom.push({ sku, rate });
          }
          return { site: i.site, sku: i.sku, bom };
        },
      );
      const rowsWrap = modal.querySelector("#bomRows");
      const errEl = modal.querySelector("#bomErr");
      const addRowBtn = modal.querySelector("#bomAddRow");
      const clearBtn = modal.querySelector("#bomClearRows");
      const pasteToggle = modal.querySelector("#bomPasteToggle");
      const pasteBox = modal.querySelector("#bomPasteBox");
      const pasteInput = modal.querySelector("#bomPasteInput");
      const pasteApply = modal.querySelector("#bomPasteApply");
      const appendBomRow = (sku = "", rate = "") => {
        if (!rowsWrap) return;
        const line = document.createElement("div");
        line.className = "row-editor-line";
        line.innerHTML =
          `<select class="tone-input" aria-label="选择子件物料">${bomOpts(sku)}</select>` +
          `<div class="tone-input-group"><input class="tone-input" type="number" min="1" max="10000" step="1" placeholder="整数用量" aria-label="单件用量" value="${esc(rate)}"><span class="tone-input-group-addon">用量</span></div>` +
          '<button type="button" class="tone-btn flat" data-variant="ghost" data-rm-row>移除</button>';
        rowsWrap.append(line);
      };
      const validateBom = () => {
        if (!errEl || !rowsWrap) return;
        const seen = new Set();
        for (const el of rowsWrap.querySelectorAll(".row-editor-line")) {
          const sku = el.querySelector("select")?.value || "";
          if (!sku) continue;
          if (seen.has(sku)) {
            errEl.textContent = `存在重复子件：${sku}，请合并用量或移除重复行`;
            return;
          }
          seen.add(sku);
        }
        errEl.textContent = "";
      };
      if (i.bom?.length) {
        for (const m of i.bom) appendBomRow(m.sku, m.rate);
      } else {
        appendBomRow();
      }
      if (addRowBtn) addRowBtn.onclick = () => appendBomRow();
      if (clearBtn)
        clearBtn.onclick = () => {
          rowsWrap?.replaceChildren();
          validateBom();
        };
      if (rowsWrap) {
        rowsWrap.onclick = (e) => {
          const rm = e.target.closest("[data-rm-row]");
          if (!rm) return;
          rm.closest(".row-editor-line")?.remove();
          validateBom();
        };
        rowsWrap.onchange = validateBom;
      }
      if (pasteToggle && pasteBox) {
        pasteToggle.onclick = () => {
          pasteBox.hidden = !pasteBox.hidden;
          if (!pasteBox.hidden) pasteInput?.focus();
        };
      }
      if (pasteApply && pasteInput && rowsWrap) {
        pasteApply.onclick = () => {
          try {
            const parsed = String(pasteInput.value || "")
              .trim()
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => {
                const [sku, n, ...extra] = line.split(/[,，\t]/);
                if (extra.length) throw Error("请检查粘贴格式（每行：编码,用量）");
                return { sku: sku.trim(), rate: n?.trim() || "" };
              });
            if (!parsed.length) return;
            rowsWrap.replaceChildren();
            for (const p of parsed) appendBomRow(p.sku, p.rate);
            pasteBox.hidden = true;
            pasteInput.value = "";
            validateBom();
          } catch (err) {
            if (errEl) errEl.textContent = err.message;
          }
        };
      }
      return;
    }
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
      fileField("金蝶即时库存 Excel", "file", ".xlsx", "点击或拖拽 .xlsx 文件到此处") +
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

function buildInventoryRows() {
  const binTotals = new Map();
  for (const w of s.whStocks || []) {
    const k = key(w.site, w.sku);
    binTotals.set(k, (binTotals.get(k) || 0) + (w.qty || 0));
  }
  const pbomCounts = new Map();
  if (Array.isArray(productBomRows)) {
    for (const r of productBomRows) {
      if (!r?.sku) continue;
      const k = r.sku.toUpperCase();
      pbomCounts.set(k, (pbomCounts.get(k) || 0) + 1);
    }
  }
  const scoped = site ? s.items.filter((i) => i.site === site) : s.items;
  return scoped.map((item) => {
    const k = key(item.site, item.sku);
    const idx = itemIndexMap.get(k) ?? -1;
    const binQty = binTotals.get(k) || 0;
    const unbinned = item.stock - binQty;
    const free = d.available.get(k) ?? 0;
    const erpStock = item.erp ? item.erp.stock : null;
    const erpAvail = item.erp?.available != null ? item.erp.available : null;
    const diff = item.erp ? item.erp.stock - item.stock : null;
    const spec = item.erp?.lots?.find((l) => l.spec)?.spec || "";
    const lotText = (item.erp?.lots || [])
      .map((l) => `${l.batch || ""} ${l.owner || ""} ${l.spec || ""}`)
      .join(" ");
    const specialLot = Boolean(
      item.erp?.lots?.some(
        (l) => l.status === "废品" || l.kind === "客户",
      ),
    );
    const bomCount =
      pbomCounts.get((item.sku || "").toUpperCase()) ?? item.bom?.length ?? 0;
    return {
      item,
      idx,
      site: item.site,
      sku: item.sku,
      name: item.name,
      unit: item.unit || "",
      spec,
      stock: item.stock,
      binQty,
      unbinned,
      free,
      erpStock,
      erpAvail,
      diff,
      lead: item.lead || 0,
      bomCount,
      specialLot,
      searchText: `${item.sku} ${item.name} ${spec} ${item.site} ${lotText}`.toLowerCase(),
    };
  });
}

function invSortRows(rows) {
  const { sortBy, sortDir } = invState;
  const dir = sortDir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sortBy === "sku") return dir * a.sku.localeCompare(b.sku, "zh-CN");
    if (sortBy === "site") return dir * a.site.localeCompare(b.site, "zh-CN");
    if (sortBy === "stock") return dir * (a.stock - b.stock);
    if (sortBy === "binQty") return dir * (a.binQty - b.binQty);
    if (sortBy === "free") return dir * (a.free - b.free);
    if (sortBy === "lead") return dir * (a.lead - b.lead);
    if (sortBy === "bom") return dir * (a.bomCount - b.bomCount);
    if (sortBy === "erpStock") {
      if (a.erpStock == null && b.erpStock == null) return 0;
      if (a.erpStock == null) return 1;
      if (b.erpStock == null) return -1;
      return dir * (a.erpStock - b.erpStock);
    }
    if (sortBy === "diff" || sortBy === "absDiff") {
      if (a.diff == null && b.diff == null)
        return a.sku.localeCompare(b.sku, "zh-CN");
      if (a.diff == null) return 1;
      if (b.diff == null) return -1;
      const va = sortBy === "absDiff" ? Math.abs(a.diff) : a.diff;
      const vb = sortBy === "absDiff" ? Math.abs(b.diff) : b.diff;
      return dir * (va - vb) || a.sku.localeCompare(b.sku, "zh-CN");
    }
    return a.sku.localeCompare(b.sku, "zh-CN");
  });
}

function invFilterRows(allRows, skipChip = false) {
  const terms = (invState.q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  return allRows.filter((r) => {
    if (terms.length && !terms.every((t) => r.searchText.includes(t)))
      return false;
    if (skipChip || invState.chip === "all") return true;
    if (invState.chip === "diff") return r.diff != null && r.diff !== 0;
    if (invState.chip === "loss") return r.diff != null && r.diff < 0;
    if (invState.chip === "noErp") return r.erpStock == null;
    if (invState.chip === "zeroFree") return r.free <= 0;
    if (invState.chip === "unbinned") return r.unbinned !== 0;
    if (invState.chip === "specialLot") return r.specialLot;
    return true;
  });
}

function buildPagerHtml(currentPage, totalPages, totalItems, pageSize) {
  const start = totalItems ? (currentPage - 1) * pageSize + 1 : 0;
  const end = Math.min(totalItems, currentPage * pageSize);
  const nums = [];
  const winStart = Math.max(1, currentPage - 2);
  const winEnd = Math.min(totalPages, currentPage + 2);
  if (winStart > 1) {
    nums.push(1);
    if (winStart > 2) nums.push("…");
  }
  for (let i = winStart; i <= winEnd; i++) nums.push(i);
  if (winEnd < totalPages) {
    if (winEnd < totalPages - 1) nums.push("…");
    nums.push(totalPages);
  }
  const pageBtn = (p, label, disabled, active) =>
    `<button type="button" class="tone-btn ${active ? "is-current" : ""}" data-variant="${active ? "primary" : "secondary"}" data-inv-page="${p}" ${disabled ? "disabled" : ""}>${label}</button>`;
  return (
    `<span>显示第 <b>${start}–${end}</b> 条 / 共 <b>${totalItems}</b> 条</span>` +
    '<div class="table-pager-ctrl">' +
    `<label class="row" style="gap:4px;font-size:12px">每页<select class="tone-input" data-inv-size aria-label="每页条数">${[25, 50, 100, 200]
      .map((n) => opt(String(n), String(n), String(pageSize)))
      .join("")}</select>条</label>` +
    pageBtn(1, "«", currentPage <= 1, false) +
    pageBtn(currentPage - 1, "‹", currentPage <= 1, false) +
    nums
      .map((n) =>
        n === "…"
          ? '<span style="padding:0 4px">…</span>'
          : pageBtn(n, String(n), false, n === currentPage),
      )
      .join("") +
    pageBtn(currentPage + 1, "›", currentPage >= totalPages, false) +
    pageBtn(totalPages, "»", currentPage >= totalPages, false) +
    `<label class="row" style="gap:4px;font-size:12px">跳至<input class="tone-input page-jump" type="number" min="1" max="${totalPages}" value="${currentPage}" data-inv-jump aria-label="跳转页码">页</label>` +
    "</div>"
  );
}

function renderInventoryPage(root) {
  const allRows = buildInventoryRows();
  const last = s.lastPull;
  let latestAsOf = last?.asOf || 0;
  for (const r of allRows) {
    if (r.item.erp?.asOf && r.item.erp.asOf > latestAsOf)
      latestAsOf = r.item.erp.asOf;
  }

  const wrap = root.ownerDocument.createElement("div");
  wrap.className = "inv-page";
  root.innerHTML = "";
  root.appendChild(wrap);

  wrap.innerHTML =
    '<section class="tone-card inv-sync-bar">' +
    '<div class="between wrap">' +
    '<div class="row wrap">' +
    '<h2>金蝶对账与库存概览</h2>' +
    (s.autoSync
      ? tag(
          last?.error ? "同步失败" : last ? "定时同步已开启" : "等待首次同步",
          last?.error ? "red" : "green",
        )
      : tag("自动同步未启用", "orange")) +
    (latestAsOf
      ? `<small class="muted">最新快照 ${beijing(latestAsOf)}</small>`
      : "") +
    "</div>" +
    (allow("inventory")
      ? '<div class="row wrap">' +
        btn("金蝶余额 CSV", "stockImport", "", Upload) +
        btn("导入金蝶 Excel", "instant", "primary", Upload) +
        "</div>"
      : "") +
    "</div>" +
    '<div class="inv-kpi-row" data-slot="inv-kpis"></div>' +
    "</section>" +
    '<section class="tone-card table">' +
    '<div class="inv-toolbar">' +
    '<div class="row wrap">' +
    `<div class="search-wrap"><input class="tone-input" id="invSearch" type="search" aria-label="搜索库存物料" placeholder="搜索编码 / 名称 / 规格 / 批号（/ 聚焦）" value="${esc(invState.q)}"><button type="button" class="search-clear" id="invSearchClear" ${invState.q ? "" : "hidden"} aria-label="清空搜索">×</button></div>` +
    `<select class="tone-input" id="invSort" aria-label="排序方式">` +
    opt("absDiff:desc", "排序：差异绝对值 ↓", `${invState.sortBy}:${invState.sortDir}`) +
    opt("diff:asc", "排序：盘亏优先（差额 ↑）", `${invState.sortBy}:${invState.sortDir}`) +
    opt("free:asc", "排序：未分配最少 ↑", `${invState.sortBy}:${invState.sortDir}`) +
    opt("lead:desc", "排序：采购周期最长 ↓", `${invState.sortBy}:${invState.sortDir}`) +
    opt("stock:desc", "排序：台账数量最多 ↓", `${invState.sortBy}:${invState.sortDir}`) +
    opt("sku:asc", "排序：物料编码 A→Z", `${invState.sortBy}:${invState.sortDir}`) +
    "</select>" +
    `<button type="button" class="tone-btn" data-variant="secondary" data-inv-export>${icon(Download, 17)}导出当前筛选 CSV</button>` +
    "</div>" +
    '<div class="row wrap">' +
    '<span class="muted" id="invCount" aria-live="polite" style="font-size:12px"></span>' +
    '<button type="button" class="tone-btn flat" data-variant="ghost" data-inv-reset hidden>重置筛选</button>' +
    "</div></div>" +
    '<div class="table-scroll tone-table-wrap tone-scrollbar" data-slot="inv-wrap">' +
    '<table class="inv-table"><thead><tr>' +
    `<th class="col-sticky-left"><button type="button" class="th-sort" data-inv-sort="sku">物料（编码 / 名称 / 规格）</button></th>` +
    '<th class="inv-desk-only">仓库</th>' +
    '<th class="center-col inv-desk-only">单位</th>' +
    `<th class="num-col inv-desk-only"><button type="button" class="th-sort" data-inv-sort="stock">台账数量</button></th>` +
    `<th class="num-col inv-desk-only"><button type="button" class="th-sort" data-inv-sort="binQty">库位已上架</button></th>` +
    `<th class="num-col inv-desk-only"><button type="button" class="th-sort" data-inv-sort="free">未分配</button></th>` +
    `<th class="num-col inv-desk-only"><button type="button" class="th-sort" data-inv-sort="erpStock">金蝶余额 / 可用</button></th>` +
    `<th class="num-col"><button type="button" class="th-sort" data-inv-sort="absDiff">账实差额</button></th>` +
    `<th class="num-col inv-desk-only"><button type="button" class="th-sort" data-inv-sort="lead">周期</button></th>` +
    `<th class="num-col inv-desk-only"><button type="button" class="th-sort" data-inv-sort="bom">BOM</button></th>` +
    '<th class="col-sticky-right num-col">操作</th>' +
    '</tr></thead><tbody data-slot="inv-tbody"></tbody></table>' +
    "</div>" +
    '<div class="empty tone-empty-well" data-slot="inv-empty" hidden></div>' +
    '<div class="table-pager" data-slot="inv-pager"></div>' +
    "</section>";

  let searchTimer = null;
  let composing = false;
  const flashKey = window.__flashInvKey || "";
  window.__flashInvKey = "";

  // Precompute allocation breakdowns for hover tooltips.
  const delivHeld = new Map();
  for (const b of d.batches || []) {
    const k = key(b.site, b.sku);
    delivHeld.set(k, (delivHeld.get(k) || 0) + (b.ready || 0));
  }
  const prodHeld = new Map();
  for (const p of d.plans || []) {
    for (const m of p.parts || []) {
      const k = key(p.site, m.sku);
      prodHeld.set(k, (prodHeld.get(k) || 0) + (m.held || 0));
    }
  }

  const patch = () => {
    const kpiBase = buildInventoryRows();
    const diffRows = kpiBase.filter((r) => r.diff != null && r.diff !== 0);
    const posCnt = diffRows.filter((r) => r.diff > 0).length;
    const negCnt = diffRows.filter((r) => r.diff < 0).length;
    const noErpCnt = kpiBase.filter((r) => r.erpStock == null).length;
    const unbinnedCnt = kpiBase.filter((r) => r.unbinned !== 0).length;
    const zeroFreeCnt = kpiBase.filter((r) => r.free <= 0).length;
    const specialCnt = kpiBase.filter((r) => r.specialLot).length;

    const kpiEl = wrap.querySelector('[data-slot="inv-kpis"]');
    const chip = (keyName, label, count, tone = "") =>
      `<button type="button" class="inv-kpi-chip ${tone} ${invState.chip === keyName ? "is-active" : ""}" data-inv-chip="${keyName}">${label} <b>${count}</b></button>`;
    kpiEl.innerHTML =
      chip("all", "全部物料", kpiBase.length) +
      chip("diff", `账实差异 (盈${posCnt}/亏${negCnt})`, diffRows.length, diffRows.length ? "warn" : "") +
      chip("loss", "盘亏（账>金蝶）", negCnt, negCnt ? "danger" : "") +
      chip("noErp", "未同步金蝶", noErpCnt) +
      chip("unbinned", "货位未对齐", unbinnedCnt, unbinnedCnt ? "warn" : "") +
      chip("zeroFree", "零可用", zeroFreeCnt, zeroFreeCnt ? "danger" : "") +
      chip("specialLot", "废品 / 客供", specialCnt);

    const filtered = invSortRows(invFilterRows(kpiBase));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / invState.pageSize));
    if (invState.page > totalPages) invState.page = totalPages;
    if (invState.page < 1) invState.page = 1;
    const start = (invState.page - 1) * invState.pageSize;
    const slice = filtered.slice(start, start + invState.pageSize);

    wrap.querySelector("#invCount").textContent =
      invState.q || invState.chip !== "all"
        ? `筛选出 ${total} / ${kpiBase.length} 项`
        : `共 ${total} 项物料`;
    const resetBtn = wrap.querySelector("[data-inv-reset]");
    if (resetBtn) resetBtn.hidden = !invState.q && invState.chip === "all";
    const clearBtn = wrap.querySelector("#invSearchClear");
    if (clearBtn) clearBtn.hidden = !wrap.querySelector("#invSearch").value;

    wrap.querySelectorAll("[data-inv-sort]").forEach((btnEl) => {
      const k = btnEl.dataset.invSort;
      if (k === invState.sortBy) btnEl.dataset.dir = invState.sortDir;
      else delete btnEl.dataset.dir;
    });

    const tbody = wrap.querySelector('[data-slot="inv-tbody"]');
    const emptyEl = wrap.querySelector('[data-slot="inv-empty"]');
    const wrapEl = wrap.querySelector('[data-slot="inv-wrap"]');
    const pagerEl = wrap.querySelector('[data-slot="inv-pager"]');

    if (!slice.length) {
      tbody.innerHTML = "";
      wrapEl.hidden = true;
      emptyEl.hidden = false;
      emptyEl.innerHTML = kpiBase.length
        ? '未找到符合筛选条件的物料 <button type="button" class="tone-btn flat" data-variant="ghost" data-inv-reset>重置筛选</button>'
        : `当前仓库暂无物料档案 ${allow("importStock") ? btn("导入库存", "importStock", "primary") : ""} ${allow("item") ? btn("新增物料", "item", "") : ""}`;
      pagerEl.innerHTML = "";
      return;
    }

    wrapEl.hidden = false;
    emptyEl.hidden = true;
    const canCount = allow("count");
    const canLead = allow("lead");
    const qText = invState.q;

    tbody.innerHTML = slice
      .map((r) => {
        const rowKey = key(r.site, r.sku);
        const diffCls =
          r.diff == null
            ? ""
            : r.diff < 0
              ? "inv-diff-neg"
              : r.diff > 0
                ? "inv-diff-pos"
                : "";
        const flashCls = flashKey && flashKey === rowKey ? "row-flash" : "";
        const diffHtml =
          r.diff == null
            ? '<span class="inv-zero">未同步</span>'
            : r.diff === 0
              ? '<span class="inv-zero">0</span>'
              : `<span class="${r.diff < 0 ? "inv-delta-neg" : "inv-delta-pos"}">${r.diff > 0 ? "+" : ""}${fmt(r.diff)}</span>`;
        const unbinnedHint =
          r.unbinned > 0
            ? `<small class="inv-delta-pos">待上架 ${fmt(r.unbinned)}</small>`
            : r.unbinned < 0
              ? `<small class="inv-delta-neg">超台账 ${fmt(-r.unbinned)}</small>`
              : "";
        const dH = delivHeld.get(rowKey) || 0;
        const pH = prodHeld.get(rowKey) || 0;
        const allocTitle = `台账 ${fmt(r.stock)} − 交付占 ${fmt(dH)} − 生产占 ${fmt(pH)} = 未分配 ${fmt(r.free)}`;
        const leadCell = canLead
          ? `<span class="inline-editable" data-inv-edit-lead="${r.idx}" title="点击快速修改采购周期">${r.lead ? `${r.lead} <small style="display:inline" class="muted">天</small>` : '<span class="inv-zero">设定</span>'}</span>`
          : r.lead
            ? `${r.lead} <small style="display:inline" class="muted">天</small>`
            : '<span class="inv-zero">—</span>';
        return (
          `<tr class="${[diffCls, flashCls].filter(Boolean).join(" ")}" tabindex="0" data-a="stock:${r.idx}">` +
          `<td class="col-sticky-left"><div class="cell-primary"><b title="${esc(r.sku)}">${copyUnit(r.sku, `<span class="mono">${highlightMatch(r.sku, qText)}</span>`)}</b><small title="${esc(r.name + (r.spec ? " · " + r.spec : ""))}">${highlightMatch(r.name, qText)}${r.spec ? " · " + highlightMatch(r.spec, qText) : ""}</small></div></td>` +
          `<td class="inv-desk-only">${esc(r.site)}</td>` +
          `<td class="center-col inv-desk-only muted">${esc(r.unit || "—")}</td>` +
          `<td class="num-col inv-desk-only">${r.stock === 0 ? '<span class="inv-zero">0</span>' : fmt(r.stock)}</td>` +
          `<td class="num-col inv-desk-only">${fmt(r.binQty)}${unbinnedHint}</td>` +
          `<td class="num-col inv-desk-only" title="${esc(allocTitle)}">${r.free <= 0 ? '<span class="inv-delta-neg">0</span>' : `<b>${fmt(r.free)}</b>`}</td>` +
          `<td class="num-col inv-desk-only">${
            r.erpStock == null
              ? '<span class="inv-zero">—</span>'
              : `${fmt(r.erpStock)}${r.erpAvail != null ? `<small class="muted">可用 ${fmt(r.erpAvail)}</small>` : ""}`
          }</td>` +
          `<td class="num-col">${diffHtml}</td>` +
          `<td class="num-col inv-desk-only">${leadCell}</td>` +
          `<td class="num-col inv-desk-only">${r.bomCount ? `${r.bomCount}` : '<span class="inv-zero">—</span>'}</td>` +
          `<td class="inv-m-metrics"><div><span>台账</span><b>${fmt(r.stock)}</b></div><div><span>金蝶</span><b>${r.erpStock == null ? "—" : fmt(r.erpStock)}</b></div><div><span>未分配</span><b>${fmt(r.free)}</b></div></td>` +
          `<td class="col-sticky-right num-col"><div class="cell-actions">` +
          (canCount
            ? `<button type="button" class="tone-btn flat" data-variant="ghost" data-inv-act="count:${r.idx}">调账</button>`
            : "") +
          `<button type="button" class="tone-btn flat" data-variant="ghost" data-inv-act="loc:${encodeURIComponent(r.site)}|${encodeURIComponent(r.sku)}">货位</button>` +
          `<button type="button" class="tone-btn flat" data-variant="ghost" data-inv-act="detail:${r.idx}">详情</button>` +
          `</div></td></tr>`
        );
      })
      .join("");

    pagerEl.innerHTML = buildPagerHtml(
      invState.page,
      totalPages,
      total,
      invState.pageSize,
    );
    attachStickyHead(wrapEl);
  };

  const exportCsv = () => {
    const filtered = invSortRows(invFilterRows(buildInventoryRows()));
    const headers = [
      "仓库",
      "物料编码",
      "物料名称",
      "规格型号",
      "单位",
      "台账数量",
      "库位已上架",
      "货位差额(台账-库位)",
      "未分配可用",
      "金蝶余额",
      "金蝶可用量",
      "账实差额(金蝶-台账)",
      "采购周期(天)",
      "BOM项数",
    ];
    const lines = [
      headers,
      ...filtered.map((r) => [
        r.site,
        r.sku,
        r.name,
        r.spec,
        r.unit,
        r.stock,
        r.binQty,
        r.unbinned,
        r.free,
        r.erpStock ?? "",
        r.erpAvail ?? "",
        r.diff ?? "",
        r.lead,
        r.bomCount,
      ]),
    ]
      .map((row) => row.map(csvCellSafe).join(","))
      .join("\r\n");
    download(`库存对账_${site || "全部仓库"}_${day()}.csv`, "\uFEFF" + lines, "text/csv;charset=utf-8");
    toast(`已导出 ${filtered.length} 条库存记录`, { type: "success" });
  };

  const searchInput = wrap.querySelector("#invSearch");
  const clearSearchBtn = wrap.querySelector("#invSearchClear");
  searchInput.addEventListener("compositionstart", () => {
    composing = true;
  });
  searchInput.addEventListener("compositionend", () => {
    composing = false;
    invState.q = searchInput.value;
    invState.page = 1;
    patch();
  });
  searchInput.addEventListener("input", () => {
    if (clearSearchBtn) clearSearchBtn.hidden = !searchInput.value;
    if (composing) return;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      invState.q = searchInput.value;
      invState.page = 1;
      patch();
    }, 150);
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.isComposing) {
      if (searchInput.value) {
        e.preventDefault();
        searchInput.value = "";
        invState.q = "";
        invState.page = 1;
        patch();
      } else {
        searchInput.blur();
      }
    }
  });
  if (clearSearchBtn) {
    clearSearchBtn.onclick = () => {
      searchInput.value = "";
      invState.q = "";
      invState.page = 1;
      patch();
      searchInput.focus();
    };
  }

  wrap.querySelector("#invSort").onchange = (e) => {
    const [by, dir] = e.target.value.split(":");
    invState.sortBy = by;
    invState.sortDir = dir;
    invState.page = 1;
    patch();
  };

  wrap.addEventListener("change", (e) => {
    if (e.target.matches("[data-inv-size]")) {
      invState.pageSize = Number(e.target.value) || 50;
      invState.page = 1;
      try {
        localStorage.setItem("ways-inv-page-size", String(invState.pageSize));
      } catch {}
      patch();
    } else if (e.target.matches("[data-inv-jump]")) {
      const next = Math.floor(Number(e.target.value));
      if (Number.isFinite(next) && next >= 1) {
        invState.page = next;
        patch();
      }
    }
  });

  wrap.addEventListener("click", (e) => {
    const leadEl = e.target.closest("[data-inv-edit-lead]");
    if (leadEl) {
      e.stopPropagation();
      const idx = Number(leadEl.dataset.invEditLead);
      const it = s.items[idx];
      if (!it || leadEl.querySelector("input")) return;
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = "0";
      inp.max = "365";
      inp.step = "1";
      inp.value = String(it.lead || 0);
      inp.className = "tone-input inline-input";
      const origHtml = leadEl.innerHTML;
      leadEl.innerHTML = "";
      leadEl.appendChild(inp);
      inp.focus();
      inp.select();
      let done = false;
      const cancel = () => {
        if (done) return;
        done = true;
        leadEl.innerHTML = origHtml;
      };
      const commit = async () => {
        if (done) return;
        done = true;
        const val = Math.floor(Number(inp.value));
        if (!Number.isFinite(val) || val < 0 || val > 365 || val === (it.lead || 0)) {
          leadEl.innerHTML = origHtml;
          return;
        }
        window.__flashInvKey = key(it.site, it.sku);
        try {
          await sync({ type: "lead", site: it.site, sku: it.sku, lead: val });
        } catch (err) {
          toast(err.message || "更新采购周期失败", { type: "error" });
          leadEl.innerHTML = origHtml;
        }
      };
      inp.addEventListener("click", (ev) => ev.stopPropagation());
      inp.addEventListener("blur", cancel);
      inp.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") {
          ev.preventDefault();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          cancel();
        }
      });
      return;
    }

    const chipBtn = e.target.closest("[data-inv-chip]");
    if (chipBtn) {
      invState.chip = chipBtn.dataset.invChip;
      invState.page = 1;
      patch();
      syncNavActive();
      return;
    }
    if (e.target.closest("[data-inv-reset]")) {
      invState.q = "";
      invState.chip = "all";
      invState.page = 1;
      searchInput.value = "";
      patch();
      syncNavActive();
      return;
    }
    const sortBtn = e.target.closest("[data-inv-sort]");
    if (sortBtn) {
      const col = sortBtn.dataset.invSort;
      if (invState.sortBy === col) {
        invState.sortDir = invState.sortDir === "asc" ? "desc" : "asc";
      } else {
        invState.sortBy = col;
        invState.sortDir = ["sku", "site", "free"].includes(col) ? "asc" : "desc";
      }
      const sortSel = wrap.querySelector("#invSort");
      if (sortSel) sortSel.value = `${invState.sortBy}:${invState.sortDir}`;
      invState.page = 1;
      patch();
      return;
    }
    const pageBtn = e.target.closest("[data-inv-page]");
    if (pageBtn && !pageBtn.disabled) {
      invState.page = Number(pageBtn.dataset.invPage);
      patch();
      const tbl = wrap.querySelector(".table");
      if (tbl && tbl.getBoundingClientRect().top < 0)
        tbl.scrollIntoView({ block: "start" });
      return;
    }
    if (e.target.closest("[data-inv-export]")) {
      exportCsv();
      return;
    }
    const actBtn = e.target.closest("[data-inv-act]");
    if (actBtn) {
      e.stopPropagation();
      const val = actBtn.dataset.invAct;
      if (val.startsWith("count:")) {
        const idx = Number(val.slice(6));
        const it = s.items[idx];
        if (it) window.__flashInvKey = key(it.site, it.sku);
        command("count", idx);
      } else if (val.startsWith("detail:")) {
        const it = s.items[Number(val.slice(7))];
        if (it) info(it);
      } else if (val.startsWith("loc:")) {
        const [st, sk] = val.slice(4).split("|").map(decodeURIComponent);
        const prevSite = site;
        const prevChip = invState.chip;
        const prevQ = invState.q;
        const prevPage = invState.page;
        returnContext = {
          targetPage: 6,
          label: "库存管理",
          detail: `${prevSite || "全部仓库"}${prevQ ? " · 搜索「" + prevQ + "」" : ""} · 第 ${prevPage} 页`,
          restore: () => {
            site = prevSite;
            invState.chip = prevChip;
            invState.q = prevQ;
            invState.page = prevPage;
            q = "";
            page = 5;
            render();
          },
        };
        site = st;
        q = sk;
        whTab = "";
        page = 6;
        render();
      }
    }
  });

  patch();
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
      fileField("库存文件", "file", ".csv", "点击或拖拽 .csv 文件到此处") +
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
      fileField("库存文件", "file", ".csv", "点击或拖拽 .csv 文件到此处"),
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
function renderRevisionsPage() {
  const list = s.demandRevisions || [];
  return (
    '<section class="tone-card box table"><div class="between bar"><h2>版本记录 <small id="count" aria-live="polite"></small></h2>' +
    '<div class="row"><input class="tone-input" id="search" type="search" aria-label="搜索版本记录" placeholder="搜索版本号 / 说明 / 提交人" value="' +
    esc(q) +
    '"></div></div>' +
    (list.length
      ? list
          .map((r) =>
            btn(
              badge(History, r.state === "待确认" ? "orange" : "blue", 18) +
                "<span><b>" +
                esc(r.id + " · " + r.ref) +
                "</b><small>" +
                beijing(r.time) +
                " · " +
                esc(r.source + " · " + r.user + " · " + r.state) +
                "</small></span>" +
                icon(ChevronRight, 16),
              "diff:" + r.id,
              "risk",
            ),
          )
          .join("") +
        '<div id="noResults" class="empty tone-empty-well" hidden>暂无匹配的版本记录</div>'
      : '<div class="empty tone-empty-well">暂无需求版本记录</div>') +
    "</section>"
  );
}
function renderCustomersPage() {
  const list = s.customerInfos || [];
  return (
    '<section class="tone-card box table"><div class="between bar"><h2>客户信息 <small id="count" aria-live="polite"></small></h2>' +
    '<div class="row"><input class="tone-input" id="search" type="search" aria-label="搜索客户信息" placeholder="搜索客户 / 项目 / 基地 / 件号" value="' +
    esc(q) +
    '"></div></div>' +
    (!allow("customerInfo")
      ? '<div style="margin-bottom:12px">' +
        notice("仅交付计划或管理员可维护客户信息档案。") +
        "</div>"
      : "") +
    (list.length
      ? '<div class="scroll"><table><thead><tr><th>客户名称 / 项目</th><th>客户基地</th><th>客户件号</th><th>默认收货点</th><th>默认来源</th><th>操作</th></tr></thead><tbody>' +
        list
          .map(
            (c) =>
              "<tr><td>" +
              esc(c.customer) +
              (c.project ? "<small>" + esc(c.project) + "</small>" : "") +
              "</td><td>" +
              esc(c.customerSite || "—") +
              "</td><td>" +
              esc(c.part) +
              "</td><td>" +
              esc(c.dest || "—") +
              "</td><td>" +
              tag(esc(c.defaultSource || demandSources[0]), "blue") +
              '</td><td><div class="actions">' +
              (allow("customerInfo")
                ? btn("编辑", "customerInfo:" + c.id, "flat") +
                  btn("删除", "removeCustomerInfo:" + c.id, "flat")
                : "—") +
              "</div></td></tr>",
          )
          .join("") +
        '</tbody></table></div><div id="noResults" class="empty tone-empty-well" hidden>暂无匹配的客户信息</div>'
      : '<div class="empty tone-empty-well">暂未维护客户信息' +
        (allow("customerInfo")
          ? btn("立即新增客户信息", "customerInfo:new", "flat")
          : "") +
        "</div>") +
    "</section>"
  );
}
function renderMappingsPage() {
  const list = s.partMappings || [];
  return (
    '<section class="tone-card box table"><div class="between bar"><h2>件号映射 <small id="count" aria-live="polite"></small></h2>' +
    '<div class="row"><input class="tone-input" id="search" type="search" aria-label="搜索件号映射" placeholder="搜索客户 / 件号 / 内部编码 / 仓库" value="' +
    esc(q) +
    '"></div></div>' +
    (!allow("partMapping")
      ? '<div style="margin-bottom:12px">' +
        notice("仅技术人员或管理员可维护映射，交付计划可在分批时选用。") +
        "</div>"
      : "") +
    (list.length
      ? '<div class="scroll"><table><thead><tr><th>客户 / 件号</th><th>内部仓库与编码</th><th>方案 / 状态</th><th>操作</th></tr></thead><tbody>' +
        list
          .map(
            (m) =>
              "<tr><td>" +
              esc(m.customer + " · " + m.part) +
              (m.customerSite
                ? "<small>" + esc(m.customerSite) + "</small>"
                : "") +
              "</td><td>" +
              esc(m.site + " / " + m.sku) +
              "</td><td>" +
              esc(m.scheme) +
              "<small>" +
              (m.canDeliver ? "可交付" : "停交付") +
              " · " +
              (m.canProduce ? "可生产" : "仅消耗") +
              '</small></td><td><div class="actions">' +
              (allow("partMapping")
                ? btn("编辑", "partMapping:" + m.id, "flat") +
                  btn("删除", "removeMapping:" + m.id, "flat")
                : "—") +
              "</div></td></tr>",
          )
          .join("") +
        '</tbody></table></div><div id="noResults" class="empty tone-empty-well" hidden>暂无匹配的件号映射</div>'
      : '<div class="empty tone-empty-well">暂未配置客户件号映射' +
        (allow("partMapping")
          ? btn("立即新增件号映射", "partMapping:new", "flat")
          : "") +
        "</div>") +
    "</section>"
  );
}
function openRevisions() {
  const list = s.demandRevisions || [];
  show(
    "需求版本记录",
    list.length
      ? list
          .map((r) =>
            btn(
              badge(History, r.state === "待确认" ? "orange" : "blue", 18) +
                "<span><b>" +
                esc(r.id + " · " + r.ref) +
                "</b><small>" +
                beijing(r.time) +
                " · " +
                esc(r.source + " · " + r.user + " · " + r.state) +
                "</small></span>" +
                icon(ChevronRight, 16),
              "diff:" + r.id,
              "risk",
            ),
          )
          .join("")
      : '<div class="empty tone-empty-well">暂无需求版本记录</div>',
  );
}
function openRevisionDiff(revId) {
  const r = (s.demandRevisions || []).find((x) => x.id === revId);
  if (!r) return;
  show(
    "版本对比 · " + esc(r.id),
    detail(
      ["接收时间", beijing(r.time)],
      ["来源 / 提交人", r.source + " · " + r.user],
      [
        "方式",
        r.mode === "full_snapshot"
          ? "全量覆盖"
          : r.mode === "incremental"
            ? "增量变更"
            : "人工录入/变更",
      ],
      ["说明", r.ref],
      ["当前状态", r.state],
    ) +
      '<div class="scroll"><table><thead><tr><th>需求编号 / 件号</th><th>期间</th><th>原 → 新</th><th>变动</th><th>结果</th></tr></thead><tbody>' +
      r.lines
        .map(
          (l) =>
            "<tr><td>" +
            esc(l.orderId) +
            "<br><small>" +
            esc(l.part) +
            "</small></td><td>" +
            esc(l.rawPeriod) +
            "</td><td>" +
            (l.prevQty == null ? "—" : fmt(l.prevQty)) +
            " → " +
            (l.nextQty == null ? "—" : fmt(l.nextQty)) +
            "</td><td>" +
            esc(l.action) +
            "</td><td>" +
            (l.applied
              ? tag("已生效", "green")
              : tag(esc(l.conflict || "待确认"), "orange")) +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table></div>",
  );
}
function openCustomers() {
  const list = s.customerInfos || [];
  show(
    "客户信息维护",
    (allow("customerInfo")
      ? act("customerInfo", "new", "primary", "新增客户信息", Plus)
      : notice("仅交付计划或管理员可维护客户信息档案。")) +
      (list.length
        ? '<div class="scroll"><table><thead><tr><th>客户名称 / 项目</th><th>客户基地</th><th>客户件号</th><th>默认收货点</th><th>默认来源</th><th>操作</th></tr></thead><tbody>' +
          list
            .map(
              (c) =>
                "<tr><td>" +
                esc(c.customer) +
                (c.project ? "<small>" + esc(c.project) + "</small>" : "") +
                "</td><td>" +
                esc(c.customerSite || "—") +
                "</td><td>" +
                esc(c.part) +
                "</td><td>" +
                esc(c.dest || "—") +
                "</td><td>" +
                tag(esc(c.defaultSource || demandSources[0]), "blue") +
                "</td><td>" +
                (allow("customerInfo")
                  ? btn("编辑", "customerInfo:" + c.id, "flat") +
                    btn("删除", "removeCustomerInfo:" + c.id, "flat")
                  : "—") +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : '<div class="empty tone-empty-well">暂未维护客户信息，请点击上方按钮建档</div>'),
  );
}
function openMappings() {
  const list = s.partMappings || [];
  show(
    "客户件号与内部编码映射",
    (allow("partMapping")
      ? act("partMapping", "new", "primary", "新增件号映射", Plus)
      : notice("仅技术人员或管理员可维护映射，交付计划可在分批时选用。")) +
      (list.length
        ? '<div class="scroll"><table><thead><tr><th>客户 / 件号</th><th>内部仓库与编码</th><th>方案 / 状态</th><th>操作</th></tr></thead><tbody>' +
          list
            .map(
              (m) =>
                "<tr><td>" +
                esc(m.customer + " · " + m.part) +
                (m.customerSite
                  ? "<small>" + esc(m.customerSite) + "</small>"
                  : "") +
                "</td><td>" +
                esc(m.site + " / " + m.sku) +
                "</td><td>" +
                esc(m.scheme) +
                "<small>" +
                (m.canDeliver ? "可交付" : "停交付") +
                " · " +
                (m.canProduce ? "可生产" : "仅消耗") +
                "</small></td><td>" +
                (allow("partMapping")
                  ? btn("编辑", "partMapping:" + m.id, "flat") +
                    btn("删除", "removeMapping:" + m.id, "flat")
                  : "—") +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : '<div class="empty tone-empty-well">暂未配置客户件号映射</div>'),
  );
}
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
    if (!aside.contains(e.target)) {
      aside.classList.remove("open");
      return;
    }
    if (!el?.dataset.a?.startsWith("navToggle:")) {
      aside.classList.remove("open");
    }
  }
  if (!el || busy) return;
  const [t, ...rest] = el.dataset.a.split(":"),
    id = rest.join(":");
  switch (t) {
    case "matrix":
      openMatrix({
        orders: d.orders.filter(
          (o) =>
            o.kind === kinds[0] &&
            o.granularity === "month" &&
            o.status !== "已取消" &&
            !o.pendingChange,
        ),
        items: s.items,
        show,
        sync,
        esc,
        opt,
        fmt,
      });
      break;
    case "theme":
      root.classList.add("tone-theme-switching");
      setView("theme", root.dataset.theme === "dark" ? "light" : "dark");
      updateControls();
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("tone-theme-switching")));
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
      go(7, id);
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
      if (page === 3) planPackFilter = "";
      if (page === 5 || page === 6) site = "";
      go(page);
      break;
    case "planLayout":
      if (filter === "cancelled") filter = "";
      planLayout = id === "matrix" ? "matrix" : "table";
      render();
      break;
    case "planMatrixSpan":
      planMatrixSpan = id === "compact" ? "compact" : "continuous";
      render();
      break;
    case "exportPlanMatrix":
      exportPlanMatrixCsv();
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
      collapsedNav.delete(2);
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
      if (s) requestModalClose();
      break;
    case "returnBack": {
      const ctx = returnContext;
      returnContext = null;
      if (ctx?.restore) ctx.restore();
      break;
    }
    case "jumpBom": {
      if (modal.open) modal.close();
      window.__pendingBomKey = decodeURIComponent(id);
      window.__pendingBomTab = "bom";
      bomTab = "bom";
      go(9);
      break;
    }
    case "navToggle": {
      const target = +id;
      if (isNavExpanded(target)) {
        collapsedNav.add(target);
        expandedNav.delete(target);
      } else {
        collapsedNav.delete(target);
        expandedNav.add(target);
      }
      renderSidebarNav();
      break;
    }
    case "navSub": {
      const sep = id.indexOf(":");
      const mod = sep >= 0 ? id.slice(0, sep) : id;
      const sub = sep >= 0 ? id.slice(sep + 1) : "";
      if (modal.open) modal.close();
      q = "";
      if (mod === "demand") {
        if (page !== 1) activeBomCtrl = null;
        page = 1;
        collapsedNav.delete(1);
        demandTab = sub;
        if (!sub) {
          filter = "";
        }
        render();
        window.scrollTo(0, 0);
      } else if (mod === "delivery") {
        if (page !== 2) activeBomCtrl = null;
        page = 2;
        collapsedNav.delete(2);
        filter = sub;
        periodMode = "";
        render();
        window.scrollTo(0, 0);
      } else if (mod === "plan") {
        if (page !== 3) activeBomCtrl = null;
        page = 3;
        collapsedNav.delete(3);
        planView = "plans";
        planPackFilter = "";
        periodMode = "";
        if (sub === "matrix") {
          planLayout = "matrix";
          filter = "";
        } else {
          planLayout = "table";
          filter = sub;
        }
        render();
        window.scrollTo(0, 0);
      } else if (mod === "kitting") {
        if (page !== 4) activeBomCtrl = null;
        page = 4;
        collapsedNav.delete(4);
        filter = sub;
        render();
        window.scrollTo(0, 0);
      } else if (mod === "inv") {
        if (page !== 5) activeBomCtrl = null;
        page = 5;
        collapsedNav.delete(5);
        invState.chip = sub || "all";
        invState.page = 1;
        render();
        window.scrollTo(0, 0);
      } else if (mod === "wh") {
        if (page !== 6) activeBomCtrl = null;
        page = 6;
        collapsedNav.delete(6);
        whTab = sub;
        render();
        window.scrollTo(0, 0);
      } else if (mod === "bom") {
        const nextBom = ["calc", "pack", "bom", "flat", "where", "materials"].includes(sub)
          ? sub
          : "calc";
        collapsedNav.delete(9);
        if (nextBom !== "materials" && page === 9 && activeBomCtrl?.isAlive?.()) {
          bomTab = nextBom;
          const targetTab = nextBom === "where" ? "flat" : nextBom;
          const targetSub = nextBom === "where" ? "where" : "flat";
          activeBomCtrl.setView(targetTab, targetSub);
          syncNavActive();
          const descEl = $("article .title p");
          if (descEl) descEl.textContent = currentSubMeta().desc;
        } else {
          bomTab = nextBom;
          page = 9;
          render();
          window.scrollTo(0, 0);
        }
      } else if (mod === "risk") {
        if (page !== 7) activeBomCtrl = null;
        page = 7;
        collapsedNav.delete(7);
        filter = sub;
        render();
        window.scrollTo(0, 0);
      }
      break;
    }
    case "go":
      if (id === "0") queue = "";
      if (id === "5") {
        invState.chip = "all";
        invState.page = 1;
      }
      if (id === "6") whTab = "";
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
    case "demandTab":
      page = 1;
      collapsedNav.delete(1);
      demandTab = id;
      render();
      break;
    case "demandView":
      demandView = id;
      render();
      break;
    case "planView":
      if (modal.open) modal.close();
      if (id === "bom") {
        bomTab = "bom";
        planView = "plans";
        go(9);
      } else {
        page = 3;
        collapsedNav.delete(3);
        planView = "plans";
        render();
      }
      break;
    case "demandMonth":
      page = 1;
      collapsedNav.delete(1);
      demandTab = "";
      demandKind = id === monthKey(0) ? kinds[0] : kinds[1];
      filter = "";
      periodMode = "月";
      periodDay = id + "-01";
      render();
      break;
    case "demandFocus":
      page = 1;
      collapsedNav.delete(1);
      demandTab = "";
      periodMode = "";
      if (id === "order") {
        demandKind = kinds[0];
        filter = "pending";
      } else if (id === "forecast") {
        demandKind = kinds[1];
        filter = "";
      } else {
        demandKind = "";
        filter = "";
      }
      render();
      break;
    case "revisions":
      if (modal.open) modal.close();
      page = 1;
      collapsedNav.delete(1);
      demandTab = "revisions";
      q = "";
      render();
      window.scrollTo(0, 0);
      break;
    case "diff":
      openRevisionDiff(id);
      break;
    case "customers":
      if (modal.open) modal.close();
      page = 1;
      collapsedNav.delete(1);
      demandTab = "customers";
      q = "";
      render();
      window.scrollTo(0, 0);
      break;
    case "removeCustomerInfo":
      show(
        "删除客户信息",
        notice(
          "确认删除客户信息 " +
            esc(id) +
            "？已录入的历史需求不会受影响，但新增需求时将不再可选。",
        ),
        () => sync({ type: "customerInfo", op: "remove", id }),
        "确认删除",
      );
      break;
    case "mappings":
      if (modal.open) modal.close();
      page = 1;
      collapsedNav.delete(1);
      demandTab = "mappings";
      q = "";
      render();
      window.scrollTo(0, 0);
      break;
    case "removeMapping":
      show(
        "删除件号映射",
        notice("确认删除映射 " + esc(id) + "？删除后分批交付需重新指定编码。"),
        () => sync({ type: "partMapping", op: "remove", id }),
        "确认删除",
      );
      break;
    case "unlinkOffset":
      show(
        "解除需求冲抵",
        notice(
          "确认解除冲抵关系 " +
            esc(id) +
            "？解除后上下级将各自保留原始未冲抵数量。",
        ),
        () => sync({ type: "offsetDemand", op: "unlink", id }),
        "确认解除",
      );
      break;
    case "confirmApply":
    case "confirmReject":
      show(
        t === "confirmApply" ? "确认需求变更生效" : "驳回新版需求变更",
        notice(
          t === "confirmApply"
            ? "确认后将以新版数量和期间替换当前有效需求。"
            : "驳回后将保留当前有效需求，清除待确认记录。",
        ) +
          optField(
            "处理说明",
            "note",
            "text",
            t === "confirmApply" ? "跟单确认" : "保留原版",
          ),
        (a) =>
          sync({
            type: "confirmDemand",
            id,
            decision: t === "confirmApply" ? "apply" : "reject",
            note: a.note,
          }),
        t === "confirmApply" ? "确认生效" : "确认驳回",
      );
      break;
    case "whTab":
      whTab = id;
      render();
      break;
    default:
      if (
        openWarehouseModal(t, id, {
          s,
          d,
          site,
          show,
          sync,
          esc,
          opt,
          fmt,
          btn,
          tag,
          notice,
          field,
          optField,
          number,
          allow,
          modal,
          toast,
        })
      )
        break;
      command(t, id);
  }
});
sync().catch((e) =>
  show("服务配置或连接异常", notice(esc(e.message)) + btn("重试", "reload")),
);
