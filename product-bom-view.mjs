import {
  buildProductBomCatalog,
  duplicateComponents,
  productKey,
  calculatePackagingForPlans,
  packagingByProduct,
  calculateUnifiedBom,
  ceilSafe,
  inferBomRule,
  normalizeProductBomRow,
  round4,
} from "./product-bom.mjs";
import { mountSearchableCombo } from "./searchable-combo.mjs";

const numFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const fmtNum = (n) => (Number.isFinite(Number(n)) ? numFmt.format(Number(n)) : "—");
const CALC_DRAFT_KEY = "ways-pbom-calc-draft-v1";

const defaultCsvCell = (v) => {
  let str = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
  return /[",\n\r]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
};

function ruleTextHtml(row) {
  const rule = inferBomRule(row);
  if (rule.mode === "per_box") {
    return (
      `<div class="pbom-rule-text">` +
      `<span>${tag("按整箱", "green")} 每 ${fmtNum(row.denominator)} 件用 ${fmtNum(row.numerator)}${row.unit ? " " + escText(row.unit) : ""}</span>` +
      `<small>${fmtNum(row.numerator)} / ${fmtNum(row.denominator)}</small></div>`
    );
  }
  if (rule.mode === "zero") {
    return `<div class="pbom-rule-text"><span>${tag("待补用量", "orange")}</span><small>0 / ${fmtNum(row.denominator)}</small></div>`;
  }
  if (row.denominator > 1) {
    return (
      `<div class="pbom-rule-text">` +
      `<span>${tag("按比例折算", "blue")} 每 ${fmtNum(row.denominator)} 件用 ${fmtNum(row.numerator)}${row.unit ? " " + escText(row.unit) : ""}</span>` +
      `<small>${fmtNum(row.numerator)} / ${fmtNum(row.denominator)}</small></div>`
    );
  }
  return (
    `<div class="pbom-rule-text">` +
    `<span>${tag("按件直耗", "blue")} 每件 ${fmtNum(row.numerator)}${row.unit ? " " + escText(row.unit) : ""}</span>` +
    `<small>${fmtNum(row.numerator)} / 1</small></div>`
  );
}

const escText = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

function readDraftPlans() {
  try {
    const raw = JSON.parse(localStorage.getItem(CALC_DRAFT_KEY) || "null");
    if (Array.isArray(raw) && raw.length) {
      return raw.map((p) => ({
        key: String(p?.key || ""),
        qty: String(p?.qty ?? ""),
      }));
    }
  } catch {}
  return [{ key: "", qty: "" }];
}

function saveDraftPlans(plans) {
  try {
    localStorage.setItem(
      CALC_DRAFT_KEY,
      JSON.stringify(plans.map((p) => ({ key: p.key || "", qty: p.qty ?? "" }))),
    );
  } catch {}
}

function makeTag(text, color = "purple") {
  const tone =
    color === "red"
      ? "destructive"
      : color === "orange"
        ? "warning"
        : color === "green"
          ? "success"
          : color === "blue"
            ? "info"
            : color === "purple" || color === "ai"
              ? "ai"
              : "neutral";
  return `<span class="tone-badge tag ${color}" data-tone="${tone}">${text}</span>`;
}

// Module-level fallback tag renderer only used inside ruleTextHtml.
let tag = makeTag;

export function mountProductBom(
  root,
  {
    esc,
    opt,
    btn,
    tag: hostTag,
    show,
    field,
    optField,
    notice,
    download,
    toast,
    csvCell = defaultCsvCell,
    highlightMatch = (t) => esc(t),
    copyUnit = (v, h) => h || `<span class="mono">${esc(v)}</span>`,
    attachStickyHead = () => {},
    canEdit,
    api,
    initialRows = null,
    sites = [],
    getLedger,
    initialTab = "bom",
    initialSubView = "flat",
    initialProductKey = "",
    hideBack = false,
    hideTabs = false,
    onBack,
    onOpenPick,
    onOpenPlanMatrix,
    onIssuePackagingPick,
    onDirectIssuePackaging,
    onChange,
    onNavigate,
  },
) {
  if (typeof hostTag === "function") tag = hostTag;
  const doc = root.ownerDocument;
  const dialog = doc.querySelector("dialog");
  const closeDialog = () => dialog?.open && dialog.close();
  const optionalField =
    optField ||
    ((t, n, type = "text", v = "", extra = "") =>
      `<label class="tone-field">${t}<input class="tone-input" name="${n}" type="${type}" value="${esc(v)}" ${extra}></label>`);

  // Instance-scoped store (never leaks between page 3 and page 9).
  const store = {
    tab:
      initialTab === "calc" || initialTab === "pack" || initialTab === "flat"
        ? initialTab
        : "bom",
    subView: initialSubView === "where" ? "where" : "flat", // flat | where
    navSearch: "",
    navProject: "",
    collapsedProjects: new Set(),
    selectedProductKey: initialProductKey || "",
    detailSearch: "",
    detailMode: "",
    flatSearch: "",
    flatProject: "",
    flatMode: "",
    flatPage: 1,
    flatPageSize: 50,
    whereSearch: "",
    whereExpanded: new Set(),
    plans: readDraftPlans(),
    calcFilter: "all", // all | box | shortage | unlinked
    calcSearch: "",
    calcExpanded: new Set(),
    showCalcDetails: false,
    // Packaging batching (sourced from production plans)
    packPlanStatus: "pending", // pending | open | pick | done | all
    packPlanProject: "",
    packPlanSearch: "",
    packSelectedPlanIds: new Set(),
    packSelectionInitialized: false,
    packFilter: "all", // all | box | aux | shortage
    packSearch: "",
    packExpanded: new Set(),
    showPackDetails: false,
  };

  const hasSeedRows = Array.isArray(initialRows);
  let rows = hasSeedRows ? [...initialRows] : [];
  let catalog = buildProductBomCatalog(rows);
  let loading = !hasSeedRows;
  let refreshing = false;
  let loadError = "";
  let reqSeq = 0;
  let flashRowId = null;
  let lastCheckedId = null;
  let prevTotalsMap = new Map();
  let lastShiftState = false;
  const selectedIds = new Set();
  const activeCombos = [];

  const token = String(Date.now() + "-" + Math.random());
  root.dataset.prodBomToken = token;
  const isAlive = () =>
    root.isConnected && root.dataset.prodBomToken === token;

  const shell = doc.createElement("div");
  shell.className = "pack-root";
  root.innerHTML = "";
  root.appendChild(shell);

  function destroyCombos() {
    while (activeCombos.length) activeCombos.pop().destroy();
  }

  function getLedgerSnapshot() {
    const snap = typeof getLedger === "function" ? getLedger() : null;
    const items = snap?.items || [];
    const whStocks = snap?.whStocks || [];
    const available = snap?.available || new Map();
    const plans = snap?.plans || [];
    const keyFn = snap?.key || ((s, k) => JSON.stringify([s, k]));

    const itemBySku = new Map();
    for (const it of items) {
      const u = (it.sku || "").toUpperCase();
      if (!u) continue;
      const list = itemBySku.get(u) || [];
      list.push(it);
      itemBySku.set(u, list);
    }

    const binsBySku = new Map();
    for (const w of whStocks) {
      if ((w.qty || 0) <= 0) continue;
      const u = (w.sku || "").toUpperCase();
      if (!u) continue;
      const set = binsBySku.get(u) || new Set();
      set.add(w.locId || w.code || "");
      binsBySku.set(u, set);
    }

    return {
      items,
      whStocks,
      available,
      plans,
      keyFn,
      itemBySku,
      binsBySku,
      packMaterials: snap?.packMaterials || [],
      canPick: Boolean(snap?.canPick),
      canPackIssue: Boolean(snap?.canPackIssue),
    };
  }

  function getComponentCatalog() {
    const map = new Map();
    for (const r of rows) {
      const code = (r.component_sku || "").trim();
      if (!code) continue;
      const k = code.toUpperCase();
      if (!map.has(k)) {
        map.set(k, {
          sku: code,
          name: r.component_name || "",
          spec: r.spec || "",
          unit: r.unit || "",
        });
      }
    }
    const { items } = getLedgerSnapshot();
    for (const it of items) {
      const code = (it.sku || "").trim();
      if (!code) continue;
      const k = code.toUpperCase();
      if (!map.has(k)) {
        map.set(k, {
          sku: code,
          name: it.name || "",
          spec: it.erp?.lots?.find((l) => l.spec)?.spec || "",
          unit: it.unit || "",
        });
      }
    }
    return map;
  }

  function getProductStats(prod) {
    return {
      total: prod.lines.length,
      boxCount: prod.lines.filter(l => l.denominator > 1).length,
      missingCount: prod.lines.filter(l => !l.component_sku).length,
      dupKinds: prod.duplicates.size,
    };
  }

  function duplicateText(group) {
    const usages = group.entries.map(r => {
      const seq = r.seq ? "序 " + r.seq : r.id ? "#" + r.id : "当前行";
      const amount = r.denominator === 1 ? r.numerator : r.numerator + "/" + r.denominator;
      return seq + "：" + amount + " " + (r.unit || "") +
        (r.need == null ? "" : " → 应领 " + fmtNum(r.need));
    });
    return esc(group.code + "（" + group.label + "） " + usages.join("，"));
  }

  function duplicateNotice(groups) {
    if (!groups.length) return "";
    return `<details class="notice warn tone-alert pbom-duplicate" data-tone="warning" ${groups.length <= 2 ? "open" : ""}>
      <summary>子项编码重复 · ${groups.length} 组，系统会逐行计算后累加，请核对用量</summary>
      ${groups.map(([source, g]) => `<div>${esc(source)} ${duplicateText(g)}</div>`).join("")}
    </details>`;
  }

  function duplicateForRow(r) {
    const prod = catalog.byKey.get(productKey(r.project, r.sku, r.customer_code));
    return r.numerator > 0 && prod?.duplicates.get((r.component_sku || "").trim().toUpperCase());
  }

  function ensureSelectedProduct() {
    if (store.selectedProductKey && catalog.byKey.has(store.selectedProductKey))
      return;
    store.selectedProductKey = catalog.products[0]?.key || "";
  }

  function notify() {
    if (typeof onChange === "function") onChange(rows);
  }

  function exportCsv(filename, headers, dataRows) {
    try {
      const lines = [headers, ...dataRows]
        .map((r) => r.map(csvCell).join(","))
        .join("\r\n");
      if (download)
        download(filename, "\uFEFF" + lines, "text/csv;charset=utf-8");
      if (toast) toast(`已导出 ${dataRows.length} 行`);
    } catch (e) {
      if (toast) toast("导出失败：" + (e?.message || "未知错误"));
    }
  }

  function buildPagerHtml(currentPage, totalPages, totalItems, pageSize, prefix) {
    const start = totalItems ? (currentPage - 1) * pageSize + 1 : 0;
    const end = Math.min(totalItems, currentPage * pageSize);
    const nums = [];
    const ws = Math.max(1, currentPage - 2);
    const we = Math.min(totalPages, currentPage + 2);
    if (ws > 1) {
      nums.push(1);
      if (ws > 2) nums.push("…");
    }
    for (let i = ws; i <= we; i++) nums.push(i);
    if (we < totalPages) {
      if (we < totalPages - 1) nums.push("…");
      nums.push(totalPages);
    }
    const pbtn = (p, label, disabled, active) =>
      `<button type="button" class="tone-btn ${active ? "is-current" : ""}" data-variant="${active ? "primary" : "secondary"}" data-${prefix}-page="${p}" ${disabled ? "disabled" : ""}>${label}</button>`;
    return (
      `<span>显示第 <b>${start}–${end}</b> 条 / 共 <b>${totalItems}</b> 条</span>` +
      '<div class="table-pager-ctrl">' +
      `<label class="row" style="gap:4px;font-size:12px">每页<select class="tone-input" data-${prefix}-size aria-label="每页条数">${[25, 50, 100, 200]
        .map((n) => opt(String(n), String(n), String(pageSize)))
        .join("")}</select>条</label>` +
      pbtn(1, "«", currentPage <= 1, false) +
      pbtn(currentPage - 1, "‹", currentPage <= 1, false) +
      nums
        .map((n) =>
          n === "…"
            ? '<span style="padding:0 4px">…</span>'
            : pbtn(n, String(n), false, n === currentPage),
        )
        .join("") +
      pbtn(currentPage + 1, "›", currentPage >= totalPages, false) +
      pbtn(totalPages, "»", currentPage >= totalPages, false) +
      `<label class="row" style="gap:4px;font-size:12px">跳至<input class="tone-input page-jump" type="number" min="1" max="${totalPages}" value="${currentPage}" data-${prefix}-jump aria-label="跳转页码">页</label>` +
      "</div>"
    );
  }

  async function reload(showToast = false) {
    const seq = ++reqSeq;
    if (rows.length) {
      refreshing = true;
      shell.setAttribute("aria-busy", "true");
      patchMeta();
    } else {
      loading = true;
      loadError = "";
      renderStatus();
    }
    try {
      const res = await api.list();
      if (!isAlive() || seq !== reqSeq) return;
      rows = Array.isArray(res?.rows) ? res.rows : [];
      catalog = buildProductBomCatalog(rows);
      ensureSelectedProduct();
      const validIds = new Set(rows.map((r) => r.id));
      for (const id of [...selectedIds]) {
        if (!validIds.has(id)) selectedIds.delete(id);
      }
      notify();
      loading = false;
      refreshing = false;
      loadError = "";
      shell.removeAttribute("aria-busy");
      mountShell();
      if (showToast && toast) toast(`已同步 ${rows.length} 条 BOM 记录`);
    } catch (e) {
      if (!isAlive() || seq !== reqSeq) return;
      loading = false;
      refreshing = false;
      shell.removeAttribute("aria-busy");
      if (!rows.length) {
        loadError = e.message || "加载 BOM 数据库失败";
        renderStatus();
      } else if (showToast && toast) {
        toast("刷新失败：" + (e.message || "请重试"));
        patchMeta();
      } else {
        patchMeta();
      }
    }
  }

  function applyLocal(mode, rowOrId) {
    if (mode === "create") rows = [...rows, rowOrId];
    else if (mode === "update")
      rows = rows.map((r) => (r.id === rowOrId.id ? rowOrId : r));
    else if (mode === "delete") rows = rows.filter((r) => r.id !== rowOrId);
    else if (mode === "batchDelete") {
      const drop = new Set(rowOrId);
      rows = rows.filter((r) => !drop.has(r.id));
      for (const id of rowOrId) selectedIds.delete(id);
    }
    catalog = buildProductBomCatalog(rows);
    ensureSelectedProduct();
    notify();
    patchMeta();
    patchActiveTab();
  }

  function renderStatus() {
    if (loading) {
      shell.innerHTML =
        '<section class="tone-card box stack">' +
        '<div class="pbom-skeleton" style="width:40%;height:20px"></div>' +
        '<div class="pbom-skeleton" style="width:100%"></div>' +
        '<div class="pbom-skeleton" style="width:94%"></div>' +
        '<div class="pbom-skeleton" style="width:88%"></div>' +
        '<div class="pbom-skeleton" style="width:96%"></div>' +
        '<div class="pbom-skeleton" style="width:72%"></div>' +
        "</section>";
      return;
    }
    if (loadError) {
      shell.innerHTML =
        `<section class="tone-card box stack">${notice(esc(loadError))}` +
        `<div class="row">${btn("重试", "pbomReload", "")}${!hideBack && onBack ? btn("返回", "pbomBack", "") : ""}</div></section>`;
      shell.querySelector('[data-a="pbomReload"]')?.addEventListener("click", () => reload(true));
      shell.querySelector('[data-a="pbomBack"]')?.addEventListener("click", () => onBack?.());
    }
  }

  function mountShell() {
    if (!isAlive()) return;
    destroyCombos();
    shell.innerHTML =
      `<div class="pack-head pbom-no-print${hideTabs ? " pack-head-meta-only" : ""}">` +
      (hideTabs
        ? ""
        : '<div class="tabs pack-tabs" role="tablist" aria-label="BOM 与配料视图">' +
          `<button type="button" role="tab" data-pbom-tab="bom" class="tone-btn ${store.tab === "bom" ? "selected" : ""}" data-variant="ghost">BOM 浏览器</button>` +
          `<button type="button" role="tab" data-pbom-tab="flat" class="tone-btn ${store.tab === "flat" ? "selected" : ""}" data-variant="ghost">全表 / 物料反查</button>` +
          `<button type="button" role="tab" data-pbom-tab="calc" class="tone-btn ${store.tab === "calc" ? "selected" : ""}" data-variant="ghost">用料计算</button>` +
          `<button type="button" role="tab" data-pbom-tab="pack" class="tone-btn ${store.tab === "pack" ? "selected" : ""}" data-variant="ghost">包装配料</button>` +
          "</div>") +
      '<div class="pack-meta" data-slot="meta"></div>' +
      "</div>" +
      '<div data-slot="panel-bom"></div>' +
      '<div data-slot="panel-flat"></div>' +
      '<div data-slot="panel-calc"></div>' +
      '<div data-slot="panel-pack"></div>';
    patchMeta();
    patchActiveTab();
  }

  function patchMeta() {
    const metaEl = shell.querySelector('[data-slot="meta"]');
    if (!metaEl) return;
    const boxCount = rows.filter((r) => r.denominator > 1).length;
    const missingCount = rows.filter((r) => !r.component_sku).length;
    const compCount = new Set(
      rows.filter((r) => r.component_sku).map((r) => r.component_sku.toUpperCase()),
    ).size;
    metaEl.innerHTML =
      `<span class="pack-meta-item">项目 <b>${catalog.projects.length}</b></span>` +
      '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
      `<span class="pack-meta-item">产品 <b>${catalog.products.length}</b></span>` +
      '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
      `<span class="pack-meta-item">物料 <b>${compCount}</b></span>` +
      '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
      `<button type="button" class="pack-meta-item pack-meta-warn" data-pbom-quick="box" title="点击查看按整箱计料行"><i></i>按箱 <b>${boxCount}</b></button>` +
      (missingCount
        ? '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
          `<button type="button" class="pack-meta-item pack-meta-warn" data-pbom-quick="missing" title="点击排查待补子件"><i></i>待补 <b>${missingCount}</b></button>`
        : "") +
      `<button type="button" class="tone-btn flat" data-variant="ghost" data-pbom-reload ${refreshing ? "disabled" : ""} style="margin-left:6px;padding-inline:8px">${refreshing ? "刷新中…" : "刷新"}</button>` +
      (!hideBack && onBack
        ? `<button type="button" class="tone-btn flat" data-variant="ghost" data-pbom-back>返回</button>`
        : "");
  }

  function patchActiveTab(notify = true) {
    destroyCombos();
    shell.querySelectorAll("[data-pbom-tab]").forEach((t) => {
      const sel = t.dataset.pbomTab === store.tab;
      t.classList.toggle("selected", sel);
      t.setAttribute("aria-selected", String(sel));
    });
    const pBom = shell.querySelector('[data-slot="panel-bom"]');
    const pFlat = shell.querySelector('[data-slot="panel-flat"]');
    const pCalc = shell.querySelector('[data-slot="panel-calc"]');
    const pPack = shell.querySelector('[data-slot="panel-pack"]');
    if (!pBom || !pFlat || !pCalc || !pPack) return;
    pBom.hidden = store.tab !== "bom";
    pFlat.hidden = store.tab !== "flat";
    pCalc.hidden = store.tab !== "calc";
    pPack.hidden = store.tab !== "pack";

    if (store.tab === "bom") mountBomBrowser(pBom);
    else if (store.tab === "flat") mountFlatAndWhere(pFlat);
    else if (store.tab === "pack") mountPackWorkbench(pPack);
    else mountCalcWorkbench(pCalc);
    if (notify) onNavigate?.(store.tab, store.subView);
  }

  /* ================= TAB 1: BOM 浏览器（左树右表） ================= */
  function mountBomBrowser(container) {
    ensureSelectedProduct();
    container.innerHTML =
      '<div class="pbom-shell">' +
      '<aside class="tone-card pbom-sidebar">' +
      `<select class="tone-input" id="pbomNavProj" aria-label="按项目筛选">${opt("", "全部项目（" + catalog.projects.length + "）", store.navProject)}${catalog.projects
        .map((p) => opt(p, p, store.navProject))
        .join("")}</select>` +
      `<input class="tone-input" id="pbomNavSearch" type="search" aria-label="搜索产品名称或编码" placeholder="搜产品名 / 编码 / 客户码" value="${esc(store.navSearch)}">` +
      '<div class="pbom-nav-list" data-slot="nav-list"></div>' +
      "</aside>" +
      '<section class="tone-card table" data-slot="prod-detail"></section>' +
      "</div>";

    patchBomNav();
    patchBomDetail();

    const navSearch = container.querySelector("#pbomNavSearch");
    let composing = false;
    let tmr = null;
    navSearch.addEventListener("compositionstart", () => {
      composing = true;
    });
    navSearch.addEventListener("compositionend", () => {
      composing = false;
      store.navSearch = navSearch.value;
      patchBomNav();
    });
    navSearch.addEventListener("input", () => {
      if (composing) return;
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        store.navSearch = navSearch.value;
        patchBomNav();
      }, 120);
    });
    container.querySelector("#pbomNavProj").onchange = (e) => {
      store.navProject = e.target.value;
      patchBomNav();
    };
  }

  function patchBomNav() {
    const listEl = shell.querySelector('[data-slot="nav-list"]');
    if (!listEl) return;
    const terms = store.navSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const projects = store.navProject
      ? [store.navProject].filter((p) => catalog.byProject.has(p))
      : catalog.projects;

    const groupsHtml = projects
      .map((proj) => {
        const prods = (catalog.byProject.get(proj) || []).filter((pr) => {
          if (!terms.length) return true;
          const hay = `${pr.project} ${pr.product_name} ${pr.sku} ${pr.customer_code}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        });
        if (!prods.length) return "";
        const collapsed = !terms.length && store.collapsedProjects.has(proj);
        return (
          `<div class="pbom-proj-group">` +
          `<button type="button" class="pbom-proj-head" data-pbom-proj-toggle="${esc(proj)}">` +
          `<span>${collapsed ? "▸" : "▾"} ${esc(proj)}</span><span>${prods.length}</span></button>` +
          (collapsed
            ? ""
            : `<div class="pbom-prod-list">` +
              prods
                .map((pr) => {
                  const st = getProductStats(pr);
                  const active = pr.key === store.selectedProductKey;
                  return (
                    `<button type="button" class="pbom-prod-item ${active ? "is-active" : ""}" data-pbom-prod="${esc(pr.key)}">` +
                    `<div class="pbom-prod-meta"><b title="${esc(pr.product_name)}">${esc(pr.product_name)}</b>` +
                    `<small class="mono">${esc(pr.sku)}${pr.customer_code ? " · " + esc(pr.customer_code) : ""}</small></div>` +
                    `<div class="pbom-prod-badges">` +
                    (st.dupKinds ? tag("重复 " + st.dupKinds, "orange") : "") +
                    (st.missingCount ? '<span class="combo-opt-warn" title="有待补子件">●</span>' : "") +
                    (st.boxCount ? `<span class="pbom-box-pill" title="含 ${st.boxCount} 项整箱料">箱${st.boxCount}</span>` : "") +
                    `<span title="共 ${st.total} 行子件">${st.total}</span></div></button>`
                  );
                })
                .join("") +
              "</div>") +
          "</div>"
        );
      })
      .filter(Boolean)
      .join("");

    listEl.innerHTML =
      groupsHtml ||
      '<div class="combo-empty">未找到匹配产品</div>';
  }

  function patchBomDetail() {
    const detailEl = shell.querySelector('[data-slot="prod-detail"]');
    if (!detailEl) return;
    const prod = catalog.byKey.get(store.selectedProductKey);
    if (!prod) {
      detailEl.innerHTML =
        `<div class="empty tone-empty-well">${rows.length ? "请从左侧选择一个产品查看 BOM" : canEdit ? 'BOM 数据库为空 <button type="button" class="tone-btn primary" data-variant="primary" data-pbom-add>＋ 新增 BOM</button>' : "BOM 数据库为空"}</div>`;
      return;
    }
    const st = getProductStats(prod);
    const dupMap = prod.duplicates;
    const prodSite = prod.lines.find((l) => l.site)?.site || "";

    detailEl.innerHTML =
      '<div class="pbom-prod-head">' +
      "<div>" +
      `<h2>${esc(prod.product_name)} ${tag(esc(prod.project), "blue")}</h2>` +
      '<div class="pbom-subline">' +
      `<span class="mono">SKU: ${esc(prod.sku)}</span>` +
      (prod.customer_code ? `<span>客户编码: ${esc(prod.customer_code)}</span>` : "") +
      (prodSite ? `<span>仓库: ${esc(prodSite)}</span>` : "") +
      `<span>子件 ${st.total} 行</span>` +
      (st.boxCount ? `<span>整箱规则 ${st.boxCount} 项</span>` : "") +
      (st.dupKinds ? `<span>重复编码 ${st.dupKinds} 组</span>` : "") +
      (st.missingCount ? tag(`待补子件 ${st.missingCount}`, "orange") : "") +
      "</div></div>" +
      '<div class="row wrap">' +
      `<button type="button" class="tone-btn" data-variant="secondary" data-pbom-add-to-calc="${esc(prod.key)}">加入配料计算</button>` +
      `<button type="button" class="tone-btn" data-variant="secondary" data-pbom-export-prod="${esc(prod.key)}">导出此产品 CSV</button>` +
      (canEdit
        ? `<button type="button" class="tone-btn primary" data-variant="primary" data-pbom-add-for-prod="${esc(prod.key)}">＋ 新增子件</button>`
        : "") +
      "</div></div>" +
      duplicateNotice([...dupMap.values()].map(g => ["", g])) +
      '<div class="pbom-pane-bar">' +
      '<div class="row wrap">' +
      `<input class="tone-input" id="pbomDetailSearch" type="search" aria-label="筛选当前产品子件" placeholder="筛子件编码 / 名称 / 规格 / 备注" value="${esc(store.detailSearch)}">` +
      `<select class="tone-input" id="pbomDetailMode" aria-label="按规则筛选">` +
      opt("", "全部子件", store.detailMode) +
      opt("box", "按整箱（分母>1）", store.detailMode) +
      opt("piece", "按件直耗（分母=1）", store.detailMode) +
      opt("dup", "仅看重复编码", store.detailMode) +
      opt("missing", "仅看待补子件", store.detailMode) +
      "</select></div>" +
      '<span class="muted" id="pbomDetailCount" style="font-size:12px"></span>' +
      "</div>" +
      '<div class="table-scroll tone-table-wrap tone-scrollbar"><table class="pbom-detail-table"><thead><tr>' +
      (canEdit ? '<th style="width:36px"><input type="checkbox" id="pbomDetailAll" aria-label="全选当前产品子件"></th>' : "") +
      '<th class="num-col" style="width:48px">序</th>' +
      "<th>子件物料（编码 / 名称 / 规格）</th>" +
      '<th class="center-col">单位</th>' +
      "<th>计料规则</th>" +
      "<th>同料提示 / 备注</th>" +
      (canEdit ? '<th class="col-sticky-right num-col">操作</th>' : "") +
      '</tr></thead><tbody data-slot="detail-tbody"></tbody></table></div>' +
      '<div class="pbom-bulk-bar" data-slot="detail-bulk" hidden></div>';

    const drawLines = () => {
      const terms = store.detailSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const filtered = prod.lines.filter((r) => {
        if (store.detailMode === "box" && !(r.denominator > 1)) return false;
        if (store.detailMode === "piece" && r.denominator > 1) return false;
        if (store.detailMode === "missing" && r.component_sku) return false;
        if (store.detailMode === "dup") {
          const info = dupMap.get((r.component_sku || "").toUpperCase());
          if (!info || !(r.numerator > 0)) return false;
        }
        if (terms.length) {
          const hay = `${r.component_sku} ${r.component_name} ${r.spec} ${r.note} ${r.material_attr}`.toLowerCase();
          if (!terms.every((t) => hay.includes(t))) return false;
        }
        return true;
      });
      detailEl.querySelector("#pbomDetailCount").textContent = `显示 ${filtered.length} / ${prod.lines.length} 行`;
      const tbody = detailEl.querySelector('[data-slot="detail-tbody"]');
      const dQuery = store.detailSearch;
      if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="${canEdit ? 7 : 5}" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">无匹配子件</div></td></tr>`;
      } else {
        tbody.innerHTML = filtered
          .map((r) => {
            const k = (r.component_sku || "").toUpperCase();
            const dInfo = k ? dupMap.get(k) : null;
            const isDup = dInfo && r.numerator > 0;
            const isFlash = flashRowId != null && r.id === flashRowId;
            const noteHtml = canEdit
              ? `<small class="inline-editable" tabindex="0" role="button" data-pbom-edit-note="${r.id}" title="点击快速修改备注">${r.note ? highlightMatch(r.note, dQuery) : isDup ? "＋ 备注" : "添加备注"}</small>`
              : r.note
                ? `<small>${highlightMatch(r.note, dQuery)}</small>`
                : isDup
                  ? ""
                  : '<span class="muted">—</span>';
            return (
              `<tr class="${[isDup ? "pbom-dup-row" : "", isFlash ? "row-flash" : ""].filter(Boolean).join(" ")}" data-pbom-row-id="${r.id}">` +
              (canEdit
                ? `<td><input type="checkbox" data-pbom-sel="${r.id}" aria-label="选择 ${esc(r.component_sku || r.id)}" ${selectedIds.has(r.id) ? "checked" : ""}></td>`
                : "") +
              `<td class="num-col muted">${r.seq || "—"}</td>` +
              `<td><div class="cell-primary"><b>${r.component_sku ? copyUnit(r.component_sku, `<span class="mono">${highlightMatch(r.component_sku, dQuery)}</span>`) : tag("待补子件", "orange")}</b>` +
              `<small title="${esc(r.component_name + (r.spec ? " · " + r.spec : ""))}">${highlightMatch(r.component_name || "—", dQuery)}${r.spec ? " · " + highlightMatch(r.spec, dQuery) : ""}</small></div></td>` +
              `<td class="center-col muted">${esc(r.unit || "—")}</td>` +
              `<td>${ruleTextHtml(r)}</td>` +
              `<td>${
                isDup
                  ? tag("重复 " + dInfo.entries.length + " 行 · " + dInfo.label, "orange")
                  : ""
              }${noteHtml}</td>` +
              (canEdit
                ? `<td class="col-sticky-right num-col"><div class="cell-actions">` +
                  `<button type="button" class="tone-btn flat" data-variant="ghost" data-size="xs" data-pbom-edit="${r.id}">编辑</button>` +
                  `<button type="button" class="tone-btn flat" data-variant="ghost" data-size="xs" data-pbom-clone="${r.id}">复制</button>` +
                  `<button type="button" class="tone-btn flat" data-variant="ghost" style="color:var(--tone-danger-ink)" data-size="xs" data-pbom-del="${r.id}">删除</button>` +
                  `</div></td>`
                : "") +
              "</tr>"
            );
          })
          .join("");
        if (flashRowId != null) {
          const flashed = flashRowId;
          flashRowId = null;
          tbody.querySelector(`[data-pbom-row-id="${flashed}"]`)?.scrollIntoView?.({
            block: "nearest",
            behavior: "smooth",
          });
        }
      }

      const checkAll = detailEl.querySelector("#pbomDetailAll");
      if (checkAll) {
        checkAll.checked =
          filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));
        checkAll.onchange = () => {
          for (const r of filtered) {
            if (checkAll.checked) selectedIds.add(r.id);
            else selectedIds.delete(r.id);
          }
          drawLines();
        };
      }
      patchBulkBar(detailEl.querySelector('[data-slot="detail-bulk"]'));
      attachStickyHead(detailEl.querySelector(".table-scroll"));
    };

    const sInput = detailEl.querySelector("#pbomDetailSearch");
    let composing = false;
    let tmr = null;
    sInput.addEventListener("compositionstart", () => {
      composing = true;
    });
    sInput.addEventListener("compositionend", () => {
      composing = false;
      store.detailSearch = sInput.value;
      drawLines();
    });
    sInput.addEventListener("input", () => {
      if (composing) return;
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        store.detailSearch = sInput.value;
        drawLines();
      }, 120);
    });
    detailEl.querySelector("#pbomDetailMode").onchange = (e) => {
      store.detailMode = e.target.value;
      drawLines();
    };
    drawLines();
  }

  function patchBulkBar(barEl) {
    if (!barEl) return;
    if (!canEdit || !selectedIds.size) {
      barEl.hidden = true;
      return;
    }
    const selRows = rows.filter((r) => selectedIds.has(r.id));
    const prods = new Set(selRows.map((r) => r.sku));
    barEl.hidden = false;
    barEl.innerHTML =
      `<span>已选 <b>${selRows.length}</b> 条（涉及 ${prods.size} 个产品）</span>` +
      `<div class="row">` +
      `<button type="button" class="tone-btn" data-variant="secondary" data-pbom-clear-sel>取消选择</button>` +
      `<button type="button" class="tone-btn" data-variant="destructive" data-pbom-batch-del>批量删除 (${selRows.length})</button>` +
      "</div>";
  }

  /* ================= TAB 2: 全表检索 / 物料反查 ================= */
  function mountFlatAndWhere(container) {
    container.innerHTML =
      (hideTabs
        ? canEdit
          ? '<div class="between wrap" style="margin-top:8px;margin-bottom:10px">' +
            `<span class="muted" style="font-size:12px">${store.subView === "where" ? "按子件物料汇总反查被引产品与项目" : `共 ${rows.length} 条统一 BOM 明细`}</span>` +
            '<button type="button" class="tone-btn primary" data-variant="primary" data-pbom-add>＋ 新增 BOM</button>' +
            "</div>"
          : ""
        : '<div class="between wrap" style="margin-top:14px;margin-bottom:10px">' +
          '<div class="switch tone-segmented" role="group" aria-label="BOM 视图">' +
          `<button type="button" class="tone-btn ${store.subView === "flat" ? "selected" : ""}" data-variant="ghost" data-pbom-sub="flat">全部明细 (${rows.length})</button>` +
          `<button type="button" class="tone-btn ${store.subView === "where" ? "selected" : ""}" data-variant="ghost" data-pbom-sub="where">物料反查（Where-Used）</button>` +
          "</div>" +
          (canEdit
            ? '<button type="button" class="tone-btn primary" data-variant="primary" data-pbom-add>＋ 新增 BOM</button>'
            : "") +
          "</div>") +
      '<section class="tone-card table" data-slot="sub-pane"></section>';

    if (store.subView === "where") mountWhereUsed(container.querySelector('[data-slot="sub-pane"]'));
    else mountFlatTable(container.querySelector('[data-slot="sub-pane"]'));
  }

  function mountFlatTable(pane) {
    pane.innerHTML =
      '<div class="pbom-pane-bar">' +
      '<div class="row wrap">' +
      `<input class="tone-input" id="pbomFlatSearch" type="search" aria-label="全表搜索 BOM" placeholder="搜索项目 / 产品 / 子件 / 规格" value="${esc(store.flatSearch)}">` +
      `<select class="tone-input" id="pbomFlatProj" aria-label="筛选项目">${opt("", "全部项目", store.flatProject)}${catalog.projects
        .map((p) => opt(p, p, store.flatProject))
        .join("")}</select>` +
      `<select class="tone-input" id="pbomFlatMode" aria-label="计料方式">${opt("", "全部方式", store.flatMode)}${opt("box", "按整箱（分母>1）", store.flatMode)}${opt("piece", "按件直耗（分母=1）", store.flatMode)}${opt("dup", "重复编码", store.flatMode)}${opt("diff", "重复且用量或单位不同", store.flatMode)}${opt("missing", "待补子件", store.flatMode)}</select>` +
      '<button type="button" class="tone-btn" data-variant="secondary" data-pbom-export-flat>导出筛选 CSV</button>' +
      "</div>" +
      '<div class="row"><span class="muted" id="pbomFlatCount" style="font-size:12px"></span>' +
      '<button type="button" class="tone-btn flat" data-variant="ghost" data-pbom-flat-reset hidden>清空筛选</button></div>' +
      "</div>" +
      '<div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr>' +
      (canEdit ? '<th style="width:36px"><input type="checkbox" id="pbomFlatAll" aria-label="全选当前页"></th>' : "") +
      '<th class="num-col">序</th>' +
      '<th class="col-sticky-left">项目 / 产品</th>' +
      "<th>子件物料（编码 / 名称 / 规格）</th>" +
      '<th class="center-col">单位</th>' +
      "<th>计料规则</th>" +
      (canEdit ? '<th class="col-sticky-right num-col">操作</th>' : "") +
      '</tr></thead><tbody data-slot="flat-tbody"></tbody></table></div>' +
      '<div class="pbom-bulk-bar" data-slot="flat-bulk" hidden></div>' +
      '<div class="table-pager" data-slot="flat-pager"></div>';

    const getFlatFiltered = () => {
      const terms = store.flatSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
      return rows.filter((r) => {
        if (store.flatProject && r.project !== store.flatProject) return false;
        if (store.flatMode === "dup" && !duplicateForRow(r)) return false;
        if (store.flatMode === "diff") {
          const group = duplicateForRow(r);
          if (!group || group.label === "用量相同") return false;
        }
        if (store.flatMode === "box" && !(r.denominator > 1)) return false;
        if (store.flatMode === "piece" && r.denominator > 1) return false;
        if (store.flatMode === "missing" && r.component_sku) return false;
        if (terms.length) {
          const hay = `${r.project} ${r.customer_code} ${r.sku} ${r.product_name} ${r.site} ${r.component_sku} ${r.component_name} ${r.spec} ${r.note}`.toLowerCase();
          if (!terms.every((t) => hay.includes(t))) return false;
        }
        return true;
      });
    };

    const drawFlat = () => {
      const filtered = getFlatFiltered();
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / store.flatPageSize));
      if (store.flatPage > totalPages) store.flatPage = totalPages;
      if (store.flatPage < 1) store.flatPage = 1;
      const start = (store.flatPage - 1) * store.flatPageSize;
      const slice = filtered.slice(start, start + store.flatPageSize);

      pane.querySelector("#pbomFlatCount").textContent = `共 ${total} 条`;
      const rst = pane.querySelector("[data-pbom-flat-reset]");
      if (rst) rst.hidden = !store.flatSearch && !store.flatProject && !store.flatMode;

      const qFlat = store.flatSearch.trim();
      const tbody = pane.querySelector('[data-slot="flat-tbody"]');
      if (!slice.length) {
        tbody.innerHTML = `<tr><td colspan="${canEdit ? 7 : 5}" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">暂无匹配记录</div></td></tr>`;
      } else {
        tbody.innerHTML = slice
          .map((r) => {
            const duplicate = duplicateForRow(r);
            const isFlash = flashRowId != null && r.id === flashRowId;
            return (
              `<tr data-pbom-row="${r.id}" class="${isFlash ? "row-flash" : ""}">` +
              (canEdit
                ? `<td><input type="checkbox" data-pbom-sel="${r.id}" aria-label="选择 ${esc(r.sku)}" ${selectedIds.has(r.id) ? "checked" : ""}></td>`
                : "") +
              `<td class="num-col muted">${r.seq || "—"}</td>` +
              `<td class="col-sticky-left"><div class="cell-primary"><b>${highlightMatch(r.product_name, qFlat)}</b><small>${highlightMatch(r.project, qFlat)} · ${copyUnit(r.sku, highlightMatch(r.sku, qFlat))}${r.customer_code ? " (" + highlightMatch(r.customer_code, qFlat) + ")" : ""}</small></div></td>` +
              `<td><div class="cell-primary"><b>${r.component_sku ? copyUnit(r.component_sku, highlightMatch(r.component_sku, qFlat)) : tag("待补子件", "orange")}</b><small>${highlightMatch(r.component_name || "—", qFlat)}${r.spec ? " · " + highlightMatch(r.spec, qFlat) : ""}</small></div></td>` +
              `<td class="center-col muted">${esc(r.unit || "—")}</td>` +
              `<td>${ruleTextHtml(r)} ${duplicate ? tag("重复 · " + duplicate.label, "orange") : ""}</td>` +
              (canEdit
                ? `<td class="col-sticky-right num-col"><div class="cell-actions">` +
                  `<button type="button" class="tone-btn flat" data-variant="ghost" data-size="xs" data-pbom-edit="${r.id}">编辑</button>` +
                  `<button type="button" class="tone-btn flat" data-variant="ghost" data-size="xs" data-pbom-clone="${r.id}">复制</button>` +
                  `<button type="button" class="tone-btn flat" data-variant="ghost" style="color:var(--tone-danger-ink)" data-size="xs" data-pbom-del="${r.id}">删除</button>` +
                  `</div></td>`
                : "") +
              "</tr>"
            );
          })
          .join("");
        if (flashRowId != null) {
          const flashed = flashRowId;
          flashRowId = null;
          tbody.querySelector(`tr[data-pbom-row="${flashed}"]`)?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        }
      }

      const checkAll = pane.querySelector("#pbomFlatAll");
      if (checkAll) {
        checkAll.checked =
          slice.length > 0 && slice.every((r) => selectedIds.has(r.id));
        checkAll.onchange = () => {
          for (const r of slice) {
            if (checkAll.checked) selectedIds.add(r.id);
            else selectedIds.delete(r.id);
          }
          drawFlat();
        };
      }
      patchBulkBar(pane.querySelector('[data-slot="flat-bulk"]'));
      pane.querySelector('[data-slot="flat-pager"]').innerHTML = buildPagerHtml(
        store.flatPage,
        totalPages,
        total,
        store.flatPageSize,
        "pbomflat",
      );
      attachStickyHead(pane.querySelector(".table-scroll"));
    };

    const sInput = pane.querySelector("#pbomFlatSearch");
    let composing = false;
    let tmr = null;
    sInput.addEventListener("compositionstart", () => {
      composing = true;
    });
    sInput.addEventListener("compositionend", () => {
      composing = false;
      store.flatSearch = sInput.value;
      store.flatPage = 1;
      drawFlat();
    });
    sInput.addEventListener("input", () => {
      if (composing) return;
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        store.flatSearch = sInput.value;
        store.flatPage = 1;
        drawFlat();
      }, 150);
    });
    pane.querySelector("#pbomFlatProj").onchange = (e) => {
      store.flatProject = e.target.value;
      store.flatPage = 1;
      drawFlat();
    };
    pane.querySelector("#pbomFlatMode").onchange = (e) => {
      store.flatMode = e.target.value;
      store.flatPage = 1;
      drawFlat();
    };
    pane.querySelector("[data-pbom-flat-reset]").onclick = () => {
      store.flatSearch = "";
      store.flatProject = "";
      store.flatMode = "";
      store.flatPage = 1;
      sInput.value = "";
      pane.querySelector("#pbomFlatProj").value = "";
      pane.querySelector("#pbomFlatMode").value = "";
      drawFlat();
    };
    pane.querySelector("[data-pbom-export-flat]").onclick = () => {
      const list = getFlatFiltered();
      exportCsv(
        "BOM明细导出.csv",
        ["序", "项目", "客户编码", "产品编码", "产品名称", "默认仓库", "子项编码", "物料名称", "规格型号", "单位", "分子", "分母", "计料方式", "备注"],
        list.map((r) => [
          r.seq,
          r.project,
          r.customer_code,
          r.sku,
          r.product_name,
          r.site,
          r.component_sku,
          r.component_name,
          r.spec,
          r.unit,
          r.numerator,
          r.denominator,
          inferBomRule(r).label,
          r.note,
        ]),
      );
    };
    pane.addEventListener("change", (e) => {
      if (e.target.matches("[data-pbomflat-size]")) {
        store.flatPageSize = Number(e.target.value) || 50;
        store.flatPage = 1;
        drawFlat();
      } else if (e.target.matches("[data-pbomflat-jump]")) {
        const n = Math.floor(Number(e.target.value));
        if (Number.isFinite(n) && n >= 1) {
          store.flatPage = n;
          drawFlat();
        }
      }
    });
    pane.addEventListener("click", (e) => {
      const pbtn = e.target.closest("[data-pbomflat-page]");
      if (pbtn && !pbtn.disabled) {
        store.flatPage = Number(pbtn.dataset.pbomflatPage);
        drawFlat();
        if (pane.getBoundingClientRect().top < 0)
          pane.scrollIntoView({ block: "start" });
      }
    });

    drawFlat();
  }

  function mountWhereUsed(pane) {
    const ledger = getLedgerSnapshot();
    const groups = new Map();
    for (const r of rows) {
      const code = (r.component_sku || "").trim();
      if (!code) continue;
      const k = code.toUpperCase();
      let g = groups.get(k);
      if (!g) {
        const stockItems = ledger.itemBySku.get(k) || [];
        const stockTotal = stockItems.reduce((sum, x) => sum + (x.stock || 0), 0);
        g = {
          key: k,
          code,
          name: r.component_name || "",
          spec: r.spec || "",
          unit: r.unit || "",
          projects: new Set(),
          products: new Set(),
          boxLines: 0,
          stockTotal: stockItems.length ? stockTotal : null,
          lines: [],
        };
        groups.set(k, g);
      }
      g.projects.add(r.project);
      g.products.add(`${r.project}|${r.sku}|${r.customer_code}`);
      if (r.denominator > 1) g.boxLines++;
      g.lines.push(r);
    }
    const allComps = [...groups.values()].sort(
      (a, b) => b.products.size - a.products.size || a.code.localeCompare(b.code),
    );

    pane.innerHTML =
      '<div class="pbom-pane-bar">' +
      `<input class="tone-input" id="pbomWhereSearch" type="search" aria-label="反查物料" placeholder="搜索子件编码 / 名称 / 规格，反查引用" value="${esc(store.whereSearch)}">` +
      '<span class="muted" id="pbomWhereCount" style="font-size:12px"></span>' +
      "</div>" +
      '<div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr>' +
      "<th>子件物料（编码 / 名称 / 规格）</th>" +
      '<th class="center-col">单位</th>' +
      '<th class="num-col">被引产品</th>' +
      '<th class="num-col">涉及项目</th>' +
      '<th class="num-col">整箱行数</th>' +
      '<th class="num-col">当前台账</th>' +
      '<th class="num-col">明细</th>' +
      '</tr></thead><tbody data-slot="where-tbody"></tbody></table></div>';

    const drawWhere = () => {
      const terms = store.whereSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const list = terms.length
        ? allComps.filter((g) => {
            const hay = `${g.code} ${g.name} ${g.spec}`.toLowerCase();
            return terms.every((t) => hay.includes(t));
          })
        : allComps;
      pane.querySelector("#pbomWhereCount").textContent = `共 ${list.length} 项物料`;
      const tbody = pane.querySelector('[data-slot="where-tbody"]');
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">无匹配物料</div></td></tr>';
        return;
      }
      const qWhere = store.whereSearch.trim();
      tbody.innerHTML = list
        .slice(0, 200)
        .map((g) => {
          const expanded = store.whereExpanded.has(g.key);
          return (
            `<tr data-pbom-where-toggle="${esc(g.key)}" tabindex="0">` +
            `<td><div class="cell-primary"><b>${copyUnit(g.code, highlightMatch(g.code, qWhere))}</b><small>${highlightMatch(g.name || "—", qWhere)}${g.spec ? " · " + highlightMatch(g.spec, qWhere) : ""}</small></div></td>` +
            `<td class="center-col muted">${esc(g.unit || "—")}</td>` +
            `<td class="num-col"><b>${g.products.size}</b></td>` +
            `<td class="num-col">${g.projects.size}</td>` +
            `<td class="num-col">${g.boxLines || '<span class="muted">—</span>'}</td>` +
            `<td class="num-col">${g.stockTotal == null ? '<span class="muted">未建档</span>' : fmtNum(g.stockTotal)}</td>` +
            `<td class="num-col"><button type="button" class="tone-btn flat" data-variant="ghost">${expanded ? "收起 ▴" : `展开 (${g.lines.length}) ▾`}</button></td></tr>` +
            (expanded
              ? `<tr class="pbom-expand-row"><td colspan="7"><div class="scroll"><table><thead><tr><th>项目</th><th>产品</th><th>计料规则</th><th>备注</th></tr></thead><tbody>` +
                g.lines
                  .map(
                    (l) =>
                      `<tr><td>${esc(l.project)}</td><td>${esc(l.product_name)} <small class="mono">${esc(l.sku)}</small></td><td>${ruleTextHtml(l)}</td><td>${esc(l.note || "—")}</td></tr>`,
                  )
                  .join("") +
                "</tbody></table></div></td></tr>"
              : "")
          );
        })
        .join("") +
        (list.length > 200
          ? `<tr><td colspan="7" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">仅显示前 200 / ${list.length} 项物料，请输入关键词缩小范围</div></td></tr>`
          : "");
      attachStickyHead(pane.querySelector(".table-scroll"));
    };

    const sInput = pane.querySelector("#pbomWhereSearch");
    let composing = false;
    let tmr = null;
    sInput.addEventListener("compositionstart", () => {
      composing = true;
    });
    sInput.addEventListener("compositionend", () => {
      composing = false;
      store.whereSearch = sInput.value;
      drawWhere();
    });
    sInput.addEventListener("input", () => {
      if (composing) return;
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        store.whereSearch = sInput.value;
        drawWhere();
      }, 150);
    });
    pane.addEventListener("click", (e) => {
      const tr = e.target.closest("[data-pbom-where-toggle]");
      if (!tr) return;
      const k = tr.dataset.pbomWhereToggle;
      if (store.whereExpanded.has(k)) store.whereExpanded.delete(k);
      else store.whereExpanded.add(k);
      drawWhere();
    });
    drawWhere();
  }

  /* ================= TAB 3: 用料计算（左右双栏联动 + 库存缺口 + 打印） ================= */
  function buildProductComboItems() {
    return catalog.products.map((pr) => {
      const st = getProductStats(pr);
      return {
        value: pr.key,
        label: `${pr.product_name} · ${pr.sku}`,
        meta: `${pr.project} · ${st.total}项${st.boxCount ? `/箱${st.boxCount}` : ""}`,
        warn: st.missingCount > 0,
        search: `${pr.project} ${pr.product_name} ${pr.sku} ${pr.customer_code}`,
      };
    });
  }

  function validateQtyInput(raw) {
    const s = String(raw ?? "").trim();
    if (!s) return { valid: false, empty: true, qty: 0, msg: "" };
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0)
      return { valid: false, empty: false, qty: 0, msg: "请输入大于 0 的正整数" };
    if (!Number.isInteger(n))
      return {
        valid: false,
        empty: false,
        qty: 0,
        msg: "计划数量须为正整数（已禁止自动截断小数）",
      };
    return { valid: true, empty: false, qty: n, msg: "" };
  }

  function buildPlanBoxHint(prod, qty) {
    if (!prod || !qty) return "";
    const boxDens = [
      ...new Set(
        prod.lines.filter((l) => l.denominator > 1).map((l) => l.denominator),
      ),
    ].sort((a, b) => a - b);
    if (!boxDens.length) return `共 ${prod.lines.length} 项子件，全部按件直耗`;
    const parts = boxDens.slice(0, 3).map((den) => {
      const boxes = ceilSafe(qty / den);
      const rem = qty % den;
      const toFull = rem ? den - rem : 0;
      return `每箱 ${den} 件：需 ${boxes} 箱${toFull ? `（再排 ${toFull} 件满箱）` : "（整箱）"}`;
    });
    return parts.join(" · ");
  }

  function enrichTotalsWithInventory(calcResult) {
    const ledger = getLedgerSnapshot();
    const theoByCode = new Map();
    const ruleSetByCode = new Map();
    const detailsByCode = new Map();
    for (const d of calcResult.details) {
      const k = (d.component_sku || "").toUpperCase();
      if (!k) continue;
      const theo =
        d.denominator > 0 ? (d.planQty * d.numerator) / d.denominator : 0;
      theoByCode.set(k, (theoByCode.get(k) || 0) + theo);
      const rset = ruleSetByCode.get(k) || new Set();
      rset.add(d.rule);
      ruleSetByCode.set(k, rset);
      const list = detailsByCode.get(k) || [];
      list.push(d);
      detailsByCode.set(k, list);
    }

    return calcResult.totals.map((t) => {
      const k = (t.code || "").toUpperCase();
      const stockItems = ledger.itemBySku.get(k) || [];
      const linked = stockItems.length > 0;
      const ledgerStock = linked
        ? stockItems.reduce((sum, x) => sum + (x.stock || 0), 0)
        : null;
      const freeAvail = linked
        ? stockItems.reduce(
            (sum, x) => sum + (ledger.available.get(ledger.keyFn(x.site, x.sku)) ?? 0),
            0,
          )
        : null;
      const shortage = linked ? round4(Math.max(0, t.need - freeAvail)) : null;
      const bins = [...(ledger.binsBySku.get(k) || [])].filter(Boolean);
      const theo = round4(theoByCode.get(k) || 0);
      const roundExtra = round4(Math.max(0, t.need - theo));
      const rset = ruleSetByCode.get(k) || new Set();
      const ruleKind =
        rset.has("per_box") && rset.has("per_piece")
          ? "mixed"
          : rset.has("per_box")
            ? "box"
            : "piece";
      return {
        ...t,
        key: k,
        theo,
        roundExtra,
        ruleKind,
        linked,
        ledgerStock,
        freeAvail,
        shortage,
        bins,
        details: detailsByCode.get(k) || [],
      };
    });
  }

  function mountCalcWorkbench(container) {
    container.innerHTML =
      '<div class="pbom-calc-layout">' +
      '<section class="tone-card box stack">' +
      '<div class="between wrap pbom-calc-head"><h2>排产计划</h2>' +
      '<div class="row wrap" style="gap:6px">' +
      '<button type="button" class="tone-btn" data-variant="secondary" data-size="xs" data-calc-import-plans>导入生产计划</button>' +
      '<button type="button" class="tone-btn" data-variant="secondary" data-size="xs" data-calc-paste>批量粘贴</button>' +
      '<button type="button" class="tone-btn flat" data-variant="ghost" data-size="xs" data-calc-clear>清空</button>' +
      "</div></div>" +
      '<div class="stack" data-slot="plan-list"></div>' +
      '<button type="button" class="tone-btn" data-variant="secondary" data-calc-add>＋ 添加计划产品</button>' +
      '<div data-slot="calc-dup-warn"></div>' +
      "</section>" +
      '<div class="pbom-calc-sticky">' +
      '<div class="pbom-print-only"><h2>BOM 配料 / 发料单</h2><div data-slot="print-meta" style="font-size:12px;margin-bottom:10px"></div></div>' +
      '<div class="pbom-kpi-strip pbom-no-print" data-slot="calc-kpis"></div>' +
      '<div data-slot="calc-result"></div>' +
      '<div class="pbom-print-only pbom-print-sign"><div>物控制单：____________</div><div>仓管配料：____________</div><div>车间签收：____________</div></div>' +
      "</div></div>";

    patchPlanList();
    patchCalcResults();
  }

  function patchPlanList() {
    destroyCombos();
    const listEl = shell.querySelector('[data-slot="plan-list"]');
    if (!listEl) return;
    const comboItems = buildProductComboItems();
    listEl.innerHTML = store.plans
      .map((p, idx) => {
        const prod = p.key ? catalog.byKey.get(p.key) : null;
        const v = validateQtyInput(p.qty);
        const cardErr = p.key && !v.empty && !v.valid;
        return (
          `<div class="pbom-plan-card ${cardErr ? "is-error" : ""}" data-plan-card="${idx}">` +
          `<div class="between"><b style="font-size:12px;color:var(--muted)">计划 #${idx + 1}</b>` +
          '<div class="row">' +
          (prod
            ? `<button type="button" class="tone-btn flat" data-variant="ghost" data-calc-view-bom="${esc(prod.key)}" style="font-size:12px;padding-inline:6px">查看BOM</button>`
            : "") +
          (store.plans.length > 1
            ? `<button type="button" class="tone-btn flat" data-variant="ghost" data-calc-del="${idx}" style="font-size:12px;padding-inline:6px">移除</button>`
            : "") +
          "</div></div>" +
          `<div data-combo-slot="${idx}"></div>` +
          `<div class="row" style="gap:8px"><div class="tone-input-group" style="flex:1">` +
          `<input class="tone-input" type="number" min="1" step="1" data-calc-qty="${idx}" aria-label="计划 #${idx + 1} 数量" placeholder="输入数量（Enter 加下一行）" value="${esc(p.qty)}">` +
          '<span class="tone-input-group-addon">件</span></div></div>' +
          `<div class="pbom-plan-hint ${cardErr ? "err" : ""}" data-plan-hint="${idx}">${
            cardErr
              ? esc(v.msg)
              : prod && v.valid
                ? esc(buildPlanBoxHint(prod, v.qty))
                : prod
                  ? `已选：${esc(prod.project)} · ${prod.lines.length} 项子件`
                  : "可输入产品名称、内部编码或客户编码搜索"
          }</div>` +
          `<div class="pbom-quick-chips" data-plan-chips="${idx}">${buildFillBoxChips(prod, v.valid ? v.qty : 0, idx)}</div>` +
          `</div>`
        );
      })
      .join("");

    listEl.querySelectorAll("[data-combo-slot]").forEach((slot) => {
      const idx = Number(slot.dataset.comboSlot);
      const combo = mountSearchableCombo(slot, {
        items: comboItems,
        value: store.plans[idx].key,
        placeholder: "搜索项目 / 产品 / 编码 / 客户码",
        ariaLabel: `计划 #${idx + 1} 选择产品`,
        onChange: (val) => {
          store.plans[idx].key = val;
          saveDraftPlans(store.plans);
          patchPlanList();
          patchCalcResults();
        },
      });
      activeCombos.push(combo);
    });

    listEl.querySelectorAll("[data-calc-qty]").forEach((inp) => {
      let tmr = null;
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          store.plans.push({ key: "", qty: "" });
          saveDraftPlans(store.plans);
          patchPlanList();
          const lastIdx = store.plans.length - 1;
          listEl.querySelector(`[data-combo-slot="${lastIdx}"] .combo-input`)?.focus();
        }
      });
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.calcQty);
        store.plans[idx].qty = inp.value;
        saveDraftPlans(store.plans);
        const card = listEl.querySelector(`[data-plan-card="${idx}"]`);
        const hint = listEl.querySelector(`[data-plan-hint="${idx}"]`);
        const chipsEl = listEl.querySelector(`[data-plan-chips="${idx}"]`);
        const prod = store.plans[idx].key ? catalog.byKey.get(store.plans[idx].key) : null;
        const v = validateQtyInput(inp.value);
        const isErr = Boolean(store.plans[idx].key && !v.empty && !v.valid);
        card?.classList.toggle("is-error", isErr);
        if (hint) {
          hint.className = "pbom-plan-hint" + (isErr ? " err" : "");
          hint.textContent = isErr
            ? v.msg
            : prod && v.valid
              ? buildPlanBoxHint(prod, v.qty)
              : prod
                ? `已选：${prod.project} · ${prod.lines.length} 项子件`
                : "可输入产品名称、内部编码或客户编码搜索";
        }
        if (chipsEl) {
          chipsEl.innerHTML = buildFillBoxChips(prod, v.valid ? v.qty : 0, idx);
        }
        clearTimeout(tmr);
        tmr = setTimeout(patchCalcResults, 120);
      });
    });
  }

  function buildFillBoxChips(prod, qty, idx) {
    if (!prod || !qty) return "";
    const boxDens = [
      ...new Set(
        prod.lines.filter((l) => l.denominator > 1).map((l) => l.denominator),
      ),
    ].sort((a, b) => a - b);
    if (!boxDens.length) return "";
    const den = boxDens[0];
    const rem = qty % den;
    if (rem === 0) return "";
    const upBoxes = ceilSafe(qty / den);
    const addQty = den - rem;
    const upTotal = qty + addQty;
    const downBoxes = Math.floor(qty / den);
    const downTotal = downBoxes * den;
    return (
      `<button type="button" class="pbom-chip-btn is-primary" data-fill-qty="${idx}:${upTotal}">凑满 ${upBoxes} 箱 (+${addQty})</button>` +
      (downBoxes >= 1
        ? `<button type="button" class="pbom-chip-btn" data-fill-qty="${idx}:${downTotal}">退至 ${downBoxes} 箱 (-${rem})</button>`
        : "")
    );
  }

  function getActiveCalcPayload() {
    const activePlans = [];
    const seen = new Map();
    const errors = [];
    for (const p of store.plans) {
      if (!p.key) continue;
      const v = validateQtyInput(p.qty);
      if (!v.empty && !v.valid) {
        const prod = catalog.byKey.get(p.key);
        errors.push(`${prod?.product_name || p.key}：${v.msg}`);
        continue;
      }
      if (v.valid) {
        activePlans.push({ key: p.key, qty: v.qty });
        seen.set(p.key, (seen.get(p.key) || 0) + 1);
      }
    }
    const dupBoxProducts = [];
    for (const [k, cnt] of seen) {
      if (cnt > 1) {
        const prod = catalog.byKey.get(k);
        if (prod?.lines.some((l) => l.denominator > 1)) {
          dupBoxProducts.push(prod.product_name);
        }
      }
    }
    return { activePlans, errors, dupBoxProducts };
  }

  function patchCalcResults() {
    const kpiEl = shell.querySelector('[data-slot="calc-kpis"]');
    const resEl = shell.querySelector('[data-slot="calc-result"]');
    const warnEl = shell.querySelector('[data-slot="calc-dup-warn"]');
    const printMetaEl = shell.querySelector('[data-slot="print-meta"]');
    if (!kpiEl || !resEl) return;

    const { activePlans, errors, dupBoxProducts } = getActiveCalcPayload();
    if (warnEl) {
      warnEl.innerHTML = dupBoxProducts.length
        ? `<div class="notice warn tone-alert between wrap" data-tone="warning" style="gap:8px"><span>⚠️ <strong>${esc(dupBoxProducts.join("、"))}</strong> 有多行重复且含整箱包材，建议合并避免多算尾箱。</span><button type="button" class="pbom-chip-btn is-primary" data-calc-merge-dups>一键合并同类项</button></div>`
        : "";
      const groups = [];
      for (const key of new Set(activePlans.map(p => p.key))) {
        const prod = catalog.byKey.get(key);
        if (prod) for (const g of prod.duplicates.values()) groups.push([prod.sku, g]);
      }
      warnEl.innerHTML += duplicateNotice(groups);
    }

    let calcResult = { totals: [], details: [] };
    let calcErr = errors[0] || "";
    if (activePlans.length && !calcErr) {
      try {
        calcResult = calculateUnifiedBom(catalog, activePlans);
      } catch (e) {
        calcErr = e.message || "计算失败";
      }
    }

    const enriched = enrichTotalsWithInventory(calcResult);
    const boxCnt = enriched.filter((t) => t.ruleKind !== "piece").length;
    const shortCnt = enriched.filter((t) => t.shortage > 0).length;
    const unlinkCnt = enriched.filter((t) => !t.linked).length;

    const kpi = (id, label, val, tone = "") =>
      `<button type="button" class="pbom-kpi ${tone} ${store.calcFilter === id ? "is-active" : ""}" data-calc-filter="${id}"><small>${label}</small><b>${val}</b></button>`;
    kpiEl.innerHTML =
      kpi("all", "汇总物料", enriched.length) +
      kpi("box", "按整箱计料", boxCnt, boxCnt ? "warn" : "") +
      kpi("shortage", "预估缺口预警", shortCnt, shortCnt ? "danger" : "") +
      kpi("unlinked", "未在库存建档", unlinkCnt);

    if (printMetaEl) {
      const planSummary = activePlans
        .map((p) => {
          const pr = catalog.byKey.get(p.key);
          return `${pr?.product_name || p.key} × ${p.qty}`;
        })
        .join("；");
      printMetaEl.textContent = `打印时间：${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} · 排产：${planSummary || "—"}`;
    }

    if (calcErr) {
      resEl.innerHTML = `<section class="tone-card box">${notice(esc(calcErr))}</section>`;
      return;
    }
    if (!enriched.length) {
      resEl.innerHTML =
        '<section class="tone-card box"><div class="empty tone-empty-well">在左侧选择产品并输入正整数计划数量，此处实时计算汇总需求、整箱余量与库存缺口。</div></section>';
      return;
    }

    const terms = store.calcSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shownTotals = enriched.filter((t) => {
      if (store.calcFilter === "box" && t.ruleKind === "piece") return false;
      if (store.calcFilter === "shortage" && !(t.shortage > 0)) return false;
      if (store.calcFilter === "unlinked" && t.linked) return false;
      if (terms.length) {
        const hay = `${t.code} ${t.name} ${t.spec} ${t.projects.join(" ")} ${t.bins.join(" ")}`.toLowerCase();
        if (!terms.every((x) => hay.includes(x))) return false;
      }
      return true;
    });

    const ledger = getLedgerSnapshot();
    resEl.innerHTML =
      '<section class="tone-card table">' +
      '<div class="pbom-pane-bar pbom-no-print">' +
      '<div class="row wrap">' +
      `<input class="tone-input" id="pbomCalcSearch" type="search" aria-label="筛选汇总物料" placeholder="筛物料编码 / 名称 / 库位" value="${esc(store.calcSearch)}">` +
      `<button type="button" class="tone-btn" data-variant="secondary" data-calc-toggle-details aria-expanded="${store.showCalcDetails}" aria-controls="pbomCalcDetails">${
        store.showCalcDetails
          ? `收起计算明细 (${calcResult.details.length} 行)`
          : `计算明细 (${calcResult.details.length} 行)`
      }</button>` +
      "</div>" +
      '<div class="row wrap">' +
      `<button type="button" class="tone-btn" data-variant="secondary" data-calc-print ${shownTotals.length ? "" : 'disabled title="没有可打印的物料"'}>打印发料单</button>` +
      (ledger.canPick && onOpenPick
        ? '<button type="button" class="tone-btn" data-variant="secondary" data-calc-go-pick>前往领料</button>'
        : "") +
      '<button type="button" class="tone-btn primary" data-variant="primary" data-calc-export-totals>导出汇总</button>' +
      "</div></div>" +
      '<div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr>' +
      "<th>物料 / 规格</th>" +
      '<th class="center-col">单位</th>' +
      '<th class="pbom-no-print">方式</th>' +
      '<th class="num-col">应领</th>' +
      '<th class="num-col pbom-no-print">理论/余量</th>' +
      '<th class="num-col pbom-no-print">台账/可用</th>' +
      '<th class="num-col pbom-no-print">缺口</th>' +
      "<th>库位</th>" +
      '<th class="num-col pbom-no-print">来源</th>' +
      '<th class="pbom-print-only">实发 / 已拣</th>' +
      "</tr></thead><tbody>" +
      (shownTotals.length
        ? (() => {
            const nextTotalsMap = new Map();
            const cQ = store.calcSearch;
            const out = shownTotals
              .map((t) => {
                const exp = store.calcExpanded.has(t.key);
                const prevNeed = prevTotalsMap.get(t.key);
                const changed = prevTotalsMap.size > 0 && prevNeed !== undefined && prevNeed !== t.need;
                nextTotalsMap.set(t.key, t.need);
                const ruleTag =
                  t.ruleKind === "mixed"
                    ? tag("混合", "purple")
                    : t.ruleKind === "box"
                      ? tag("整箱", "green")
                      : tag("直耗", "blue");
                return (
                  `<tr data-calc-expand="${esc(t.key)}" tabindex="0">` +
                  `<td><div class="cell-primary"><b>${copyUnit(t.code, `<span class="mono">${highlightMatch(t.code, cQ)}</span>`)}</b><small>${highlightMatch(t.name, cQ)}${t.spec ? " · " + highlightMatch(t.spec, cQ) : ""}</small></div></td>` +
                  `<td class="center-col muted">${esc(t.unit || "—")}</td>` +
                  `<td class="pbom-no-print">${ruleTag}</td>` +
                  `<td class="num-col"><b class="${changed ? "num-flash" : ""}">${fmtNum(t.need)}</b></td>` +
                  `<td class="num-col pbom-no-print">${fmtNum(t.theo)}${
                    t.roundExtra > 0
                      ? `<small class="inv-delta-pos">余 +${fmtNum(t.roundExtra)}</small>`
                      : ""
                  }</td>` +
                  `<td class="num-col pbom-no-print">${
                    t.linked
                      ? `${fmtNum(t.ledgerStock)}<small class="muted">可用 ${fmtNum(t.freeAvail)}</small>`
                      : '<span class="muted">未建档</span>'
                  }</td>` +
                  `<td class="num-col pbom-no-print">${
                    !t.linked
                      ? '<span class="muted">—</span>'
                      : t.shortage > 0
                        ? `<span class="inv-delta-neg">缺 ${fmtNum(t.shortage)}</span>`
                        : tag("充足", "green")
                  }</td>` +
                  `<td><small>${esc(t.bins.slice(0, 3).join("、") || "—")}</small></td>` +
                  `<td class="num-col pbom-no-print"><button type="button" class="tone-btn flat" data-variant="ghost">${exp ? "收起" : `${t.lines} 行`}</button></td>` +
                  `<td class="pbom-print-only">□ _____</td></tr>` +
                  (exp
                    ? `<tr class="pbom-expand-row pbom-no-print"><td colspan="9"><div class="scroll"><table><thead><tr><th>项目</th><th>产品</th><th>计划量</th><th class="num-col">序</th><th>规则 / 公式</th><th>备注</th><th class="num-col">需求量</th></tr></thead><tbody>` +
                      t.details
                        .map(
                          (d) =>
                            `<tr><td>${esc(d.project)}</td><td>${esc(d.product_name)} <small class="mono">${esc(d.sku)}</small></td><td class="num-col">${fmtNum(d.planQty)}</td><td class="num-col muted">${d.seq || "—"}</td><td><span class="pbom-formula">${esc(d.formula)}</span></td><td>${esc(d.note || "—")}</td><td class="num-col"><b>${fmtNum(d.need)}</b></td></tr>`,
                        )
                        .join("") +
                      "</tbody></table></div></td></tr>"
                    : "")
                );
              })
              .join("");
            prevTotalsMap = nextTotalsMap;
            return out;
          })()
        : '<tr><td colspan="9" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">当前筛选下无物料</div></td></tr>') +
      "</tbody></table></div></section>" +
      (store.showCalcDetails
        ? `<section id="pbomCalcDetails" class="tone-card table pbom-no-print">` +
          `<div class="pbom-pane-bar"><h2>计算明细 · ${calcResult.details.length} 行</h2>` +
          '<div class="row">' +
          '<button type="button" class="tone-btn" data-variant="secondary" data-calc-export-details>导出明细 CSV</button>' +
          '<button type="button" class="tone-btn flat" data-variant="ghost" data-calc-toggle-details>收起</button>' +
          "</div></div>" +
          '<div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr><th>项目</th><th>产品</th><th class="num-col">计划量</th><th class="num-col">序</th><th>子项编码</th><th>物料名称</th><th>规则 / 公式</th><th>备注</th><th class="num-col">需求量</th></tr></thead><tbody>' +
          calcResult.details
            .map(
              (d) =>
                `<tr><td>${esc(d.project)}</td><td>${esc(d.product_name)} <small class="mono">${esc(d.sku)}</small></td><td class="num-col">${fmtNum(d.planQty)}</td><td class="num-col muted">${d.seq || "—"}</td><td class="mono">${esc(d.component_sku)}</td><td>${esc(d.component_name)}</td><td>${tag(d.ruleLabel, d.rule === "per_box" ? "green" : "blue")} <span class="pbom-formula">${esc(d.formula)}</span></td><td>${esc(d.note || "—")}</td><td class="num-col"><b>${fmtNum(d.need)}</b>${d.unit ? " " + esc(d.unit) : ""}</td></tr>`,
            )
            .join("") +
          "</tbody></table></div></section>"
        : "");

    const cSearch = resEl.querySelector("#pbomCalcSearch");
    if (cSearch) {
      let composing = false;
      let tmr = null;
      cSearch.addEventListener("compositionstart", () => {
        composing = true;
      });
      cSearch.addEventListener("compositionend", () => {
        composing = false;
        store.calcSearch = cSearch.value;
        patchCalcResults();
      });
      cSearch.addEventListener("input", () => {
        if (composing) return;
        clearTimeout(tmr);
        tmr = setTimeout(() => {
          store.calcSearch = cSearch.value;
          patchCalcResults();
        }, 150);
      });
    }
  }

  /* ================= TAB 4: 包装配料（数据来源于生产计划） ================= */
  function packStatusOf(plan) {
    return plan?.packStatus || "待配料";
  }

  function packStatusBadge(plan) {
    const st = packStatusOf(plan);
    if (st === "已配料") return tag("已配料", "green");
    if (st === "待拣料") return tag("待拣料", "orange");
    return tag("待配料", "blue");
  }

  function getPackPlansMeta() {
    const ledger = getLedgerSnapshot();
    const allPlans = ledger.plans || [];
    const perPlan = calculatePackagingForPlans(catalog, allPlans, ledger.packMaterials).planResults;
    const metaById = new Map(perPlan.map((r) => [r.plan.id, r]));
    return { ledger, allPlans, metaById };
  }

  function getPackFilteredPlans(allPlans, metaById) {
    const terms = store.packPlanSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return allPlans.filter((p) => {
      const st = packStatusOf(p);
      const left = p.left ?? p.qty - p.done;
      if (store.packPlanStatus === "pending" && (st !== "待配料" || left <= 0)) return false;
      if (store.packPlanStatus === "open" && left <= 0) return false;
      if (store.packPlanStatus === "pick" && st !== "待拣料") return false;
      if (store.packPlanStatus === "done" && st !== "已配料") return false;
      if (store.packPlanProject && (p.project || "") !== store.packPlanProject) return false;
      if (terms.length) {
        const hay = `${p.id} ${p.project || ""} ${p.productName || ""} ${p.sku || ""} ${p.customerCode || ""} ${p.site || ""} ${p.startDate || ""}`.toLowerCase();
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }

  function getCurrentPackSelection() {
    const { ledger, allPlans, metaById } = getPackPlansMeta();
    const validIds = new Set(allPlans.map((p) => p.id));
    for (const id of [...store.packSelectedPlanIds]) {
      if (!validIds.has(id)) store.packSelectedPlanIds.delete(id);
    }
    const selectedPlans = allPlans.filter((p) => store.packSelectedPlanIds.has(p.id));
    const calcResult = calculatePackagingForPlans(catalog, selectedPlans, ledger.packMaterials);
    return { ledger, allPlans, metaById, selectedPlans, calcResult };
  }

  function packUsage(t) {
    const shared = t.usage.length > 1;
    const commonProject = shared && t.usage.every(u => u.project === t.usage[0].project)
      ? t.usage[0].project : "";
    const rows = t.usage.map(({ project, name, sku, customer, need }) => {
      const showCustomer = t.usage.some(u => u.project === project && u.sku === sku && u.customer !== customer);
      const codes = [sku !== name && sku, showCustomer && customer].filter(Boolean).join(" · ");
      return `<div class="pack-recipient"><span>${commonProject ? "" : `<b>${esc(project || "未标项目")}</b> · `}${esc(name || "未标产品")}${codes ? `<small>${esc(codes)}</small>` : ""}</span>` +
        (shared ? `<strong>${fmtNum(need)} ${esc(t.unit)}</strong>` : "") + "</div>";
    });
    const heading = shared
      ? `<div class="pack-usage-heading">${commonProject ? `<b>${esc(commonProject)}</b>` : ""}<b class="pack-shared">${rows.length} 款共用</b></div>`
      : "";
    return heading + rows.join("");
  }

  function enrichPackTotals(calcResult, ledger) {
    const byPlan = new Map(calcResult.planResults.map(({ plan }) => [plan.id, plan]));
    return calcResult.totals.map((t) => {
      const k = (t.code || "").toUpperCase();
      // Deduct the balance per plan so surplus on one plan cannot offset another.
      const byId = new Map();
      for (const row of t.details) {
        byId.set(row.planId, round4((byId.get(row.planId) || 0) + row.need));
      }
      let credited = 0;
      for (const [id, need] of byId) {
        const part = byPlan.get(id)?.parts?.find((m) => m.sku.toUpperCase() === k);
        const credit = Math.min(need, part?.issued || 0);
        credited = round4(credited + credit);
        byId.set(id, credit);
      }
      const netDetails = t.details.map(row => {
        const credit = Math.min(row.need, byId.get(row.planId));
        byId.set(row.planId, round4(byId.get(row.planId) - credit));
        return { ...row, need: round4(row.need - credit) };
      });
      const need = round4(t.need - credited);
      const stockItems = (ledger.itemBySku.get(k) || []).filter(
        (it) => !t.sites.length || t.sites.includes(it.site),
      );
      const linked = stockItems.length > 0;
      const ledgerStock = linked
        ? round4(stockItems.reduce((sum, x) => sum + (x.stock || 0), 0))
        : null;
      const freeAvail = linked
        ? round4(
            stockItems.reduce(
              (sum, x) => sum + (ledger.available.get(ledger.keyFn(x.site, x.sku)) ?? 0),
              0,
            ),
          )
        : null;
      const shortage = linked ? round4(Math.max(0, need - ledgerStock)) : null;
      const bins = [...new Set(ledger.whStocks
        .filter(w => w.qty > 0 && t.sites.includes(w.site) && w.sku?.toUpperCase() === k)
        .map(w => w.locId || w.code).filter(Boolean))];
      return {
        ...t,
        need,
        credited,
        netDetails,
        linked,
        ledgerStock,
        freeAvail,
        shortage,
        bins,
      };
    });
  }

  function mountPackWorkbench(container) {
    const { allPlans, metaById } = getPackPlansMeta();
    if (!store.packSelectionInitialized) {
      store.packSelectionInitialized = true;
      for (const p of allPlans) {
        const left = p.left ?? p.qty - p.done;
        const meta = metaById.get(p.id);
        if (packStatusOf(p) === "待配料" && left > 0 && meta?.packLineCount > 0) {
          store.packSelectedPlanIds.add(p.id);
        }
      }
    }
    const projects = [...new Set(allPlans.map((p) => p.project).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "zh-CN"),
    );

    container.innerHTML =
      '<div class="pbom-calc-layout pbom-pack-layout">' +
      '<section class="tone-card box stack">' +
      '<div class="between wrap"><h2>生产计划来源</h2>' +
      '<div class="row wrap">' +
      (onOpenPlanMatrix
        ? '<button type="button" class="tone-btn flat" data-variant="ghost" data-pack-open-matrix>查看计划矩阵</button>'
        : "") +
      "</div></div>" +
      '<div class="pbom-pack-filters">' +
      `<select class="tone-input" id="pbomPackStatus" aria-label="按配料状态筛选">` +
      opt("pending", "待配料（未完工）", store.packPlanStatus) +
      opt("pick", "待拣料（已派单）", store.packPlanStatus) +
      opt("done", "已配料", store.packPlanStatus) +
      opt("open", "全部未完工", store.packPlanStatus) +
      opt("all", "全部生产计划", store.packPlanStatus) +
      "</select>" +
      `<select class="tone-input" id="pbomPackProject" aria-label="按项目筛选">` +
      opt("", `全部项目 (${projects.length})`, store.packPlanProject) +
      projects.map((pr) => opt(pr, pr, store.packPlanProject)).join("") +
      "</select>" +
      `<input class="tone-input" id="pbomPackPlanSearch" type="search" aria-label="搜索生产计划" placeholder="搜计划单号 / 产品 / 编码 / 日期" value="${esc(store.packPlanSearch)}">` +
      "</div>" +
      '<div class="between wrap" style="font-size:12px">' +
      '<span class="muted" data-slot="pack-plan-summary"></span>' +
      '<div class="row">' +
      '<button type="button" class="tone-btn flat" data-variant="ghost" data-pack-select-all style="padding-inline:6px">全选当前</button>' +
      '<button type="button" class="tone-btn flat" data-variant="ghost" data-pack-clear-sel style="padding-inline:6px">清空</button>' +
      "</div></div>" +
      '<div class="pbom-pack-plan-list" data-slot="pack-plan-list"></div>' +
      "</section>" +
      '<div class="pbom-calc-sticky">' +
      '<div class="pbom-print-only"><h2>包装配料 / 发料单</h2><div data-slot="pack-print-meta" style="font-size:12px;margin-bottom:10px"></div></div>' +
      '<div class="pbom-kpi-strip pbom-no-print" data-slot="pack-kpis"></div>' +
      '<div data-slot="pack-result"></div>' +
      '<div class="pbom-print-only pbom-print-sign"><div>计划/物控：____________</div><div>仓管发料：____________</div><div>生产签收：____________</div></div>' +
      "</div></div>";

    const statusSel = container.querySelector("#pbomPackStatus");
    const projSel = container.querySelector("#pbomPackProject");
    const searchInp = container.querySelector("#pbomPackPlanSearch");
    if (statusSel) {
      statusSel.onchange = () => {
        store.packPlanStatus = statusSel.value;
        patchPackPlanList();
      };
    }
    if (projSel) {
      projSel.onchange = () => {
        store.packPlanProject = projSel.value;
        patchPackPlanList();
      };
    }
    if (searchInp) {
      let composing = false;
      let tmr = null;
      searchInp.addEventListener("compositionstart", () => {
        composing = true;
      });
      searchInp.addEventListener("compositionend", () => {
        composing = false;
        store.packPlanSearch = searchInp.value;
        patchPackPlanList();
      });
      searchInp.addEventListener("input", () => {
        if (composing) return;
        clearTimeout(tmr);
        tmr = setTimeout(() => {
          store.packPlanSearch = searchInp.value;
          patchPackPlanList();
        }, 120);
      });
    }

    patchPackPlanList();
    patchPackResults();
  }

  function patchPackPlanList() {
    const listEl = shell.querySelector('[data-slot="pack-plan-list"]');
    const sumEl = shell.querySelector('[data-slot="pack-plan-summary"]');
    if (!listEl) return;
    const { allPlans, metaById } = getPackPlansMeta();
    const filtered = getPackFilteredPlans(allPlans, metaById);
    const selCount = allPlans.filter((p) => store.packSelectedPlanIds.has(p.id)).length;
    if (sumEl) {
      sumEl.textContent = `筛选 ${filtered.length} 张 · 已勾选 ${selCount} 张`;
    }
    if (!allPlans.length) {
      listEl.innerHTML =
        '<div class="empty tone-empty-well">当前暂无生产计划，请先在「生产计划」模块录入排产计划。</div>';
      return;
    }
    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty tone-empty-well">当前筛选条件下无生产计划</div>';
      return;
    }
    listEl.innerHTML = filtered
      .map((p) => {
        const meta = metaById.get(p.id);
        const checked = store.packSelectedPlanIds.has(p.id);
        const left = p.left ?? p.qty - p.done;
        const st = packStatusOf(p);
        const packCount = meta?.packLineCount || 0;
        return (
          `<label class="pbom-plan-card pbom-pack-plan-card ${checked ? "is-selected" : ""} ${st === "已配料" ? "is-packed" : ""}">` +
          `<div class="between" style="gap:6px">` +
          `<span class="row" style="gap:6px;min-width:0"><input type="checkbox" data-pack-plan="${esc(p.id)}" ${packCount && left > 0 ? "" : "disabled"} ${checked ? "checked" : ""}><b class="mono" style="font-size:12px">${esc(p.id)}</b></span>` +
          `${packStatusBadge(p)}</div>` +
          `<div class="pbom-pack-plan-title">${esc(p.project ? p.project + " · " : "")}${esc(p.productName || p.sku || "未命名产品")}</div>` +
          `<div class="pbom-pack-plan-meta">` +
          `<span class="mono">${esc(p.sku || "—")}</span>` +
          `<span>${esc(p.startDate || p.due || "—")}</span>` +
          `<span>待产 <b>${fmtNum(left)}</b> / ${fmtNum(p.qty)}</span>` +
          `</div>` +
          `<div class="between" style="font-size:11px;color:var(--muted)">` +
          `<span>${esc(p.site || "未关联仓库")}</span>` +
          `<span>${packCount ? `包材 ${packCount} 项（整箱 ${meta.boxLineCount}）` : '<span style="color:var(--tone-warning-ink)">未匹配包材 BOM</span>'}</span>` +
          `</div>` +
          (p.packRef
            ? `<div style="font-size:11px;color:var(--muted)">发料/任务：${esc(p.packRef)}${p.packedBy ? " · " + esc(p.packedBy) : ""}</div>`
            : "") +
          `</label>`
        );
      })
      .join("");
  }

  function patchPackResults() {
    const kpiEl = shell.querySelector('[data-slot="pack-kpis"]');
    const resEl = shell.querySelector('[data-slot="pack-result"]');
    const printMetaEl = shell.querySelector('[data-slot="pack-print-meta"]');
    if (!kpiEl || !resEl) return;

    const { ledger, selectedPlans, calcResult } = getCurrentPackSelection();
    const enriched = enrichPackTotals(calcResult, ledger).map(t => ({
      ...t, usage: packagingByProduct(t.netDetails, catalog),
    }));
    const boxCnt = enriched.filter((t) => t.ruleKind !== "aux").length;
    const auxCnt = enriched.filter((t) => t.ruleKind === "aux").length;
    const shortCnt = enriched.filter((t) => t.shortage > 0).length;

    const kpi = (id, label, val, tone = "") =>
      `<button type="button" class="pbom-kpi ${tone} ${store.packFilter === id ? "is-active" : ""}" data-pack-filter="${id}"><small>${label}</small><b>${val}</b></button>`;
    kpiEl.innerHTML =
      kpi("all", "汇总包材", enriched.length) +
      kpi("box", "按整箱包材", boxCnt, boxCnt ? "warn" : "") +
      kpi("aux", "按比例包材", auxCnt) +
      kpi("shortage", "库存缺口", shortCnt, shortCnt ? "danger" : "");

    if (printMetaEl) {
      const printedAt = new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });
      printMetaEl.textContent = `打印时间：${printedAt}　关联计划：${selectedPlans.length} 张`;
      const plans = doc.createElement("div");
      plans.className = "pack-print-plans";
      for (const p of selectedPlans) {
        const item = doc.createElement("span");
        item.textContent = `${p.id}（${p.project || ""} · ${p.sku || p.productName}，待产 ${fmtNum(p.left ?? p.qty - (p.done || 0))}）`;
        plans.append(item);
      }
      printMetaEl.append(plans);
    }

    if (!selectedPlans.length) {
      resEl.innerHTML =
        '<section class="tone-card box"><div class="empty tone-empty-well">请在左侧勾选需要配料的生产计划，系统将自动汇总整箱包材与按比例包材需求。</div></section>';
      return;
    }

    const pendingIssuePlans = selectedPlans.filter((p) => packStatusOf(p) === "待配料" && p.left > 0);
    const sitesSet = new Set(enriched.flatMap(t => t.sites));
    const canPickDispatch =
      Boolean(onIssuePackagingPick) &&
      ledger.canPick &&
      pendingIssuePlans.length > 0 &&
      sitesSet.size === 1 &&
      enriched.length > 0;
    const canDirectIssue =
      Boolean(onDirectIssuePackaging) &&
      ledger.canPackIssue &&
      pendingIssuePlans.length > 0;

    if (!enriched.length) {
      resEl.innerHTML =
        '<section class="tone-card box stack">' +
        notice(
          `已选择 <b>${selectedPlans.length}</b> 张生产计划，未匹配到启用的包材。请核对 BOM 子项编码与包材数据库。前往「BOM 与配料 → 包材数据库」维护。`,
        ) +
        "</section>";
      return;
    }

    const terms = store.packSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = enriched.filter((t) => {
      if (store.packFilter === "box" && t.ruleKind === "aux") return false;
      if (store.packFilter === "aux" && t.ruleKind !== "aux") return false;
      if (store.packFilter === "shortage" && !(t.shortage > 0)) return false;
      if (terms.length) {
        const hay = `${t.code} ${t.name} ${t.spec} ${t.projects.join(" ")} ${t.bins.join(" ")} ${t.planIds.join(" ")} ${t.usage.map(u => [u.name, u.sku, u.customer].join(" ")).join(" ")}`.toLowerCase();
        if (!terms.every((x) => hay.includes(x))) return false;
      }
      return true;
    });

    const pickHint =
      pendingIssuePlans.length > 0 && sitesSet.size > 1
        ? "所选计划含多个仓库，下发 PDA 领料单需先按同仓库筛选"
        : "下发至 PDA 备料任务，拣完自动标识「已配料」";

    resEl.innerHTML =
      duplicateNotice(calcResult.planResults.flatMap(({plan, details}) =>
        [...duplicateComponents(details).values()].map(g => [plan.id, g]))) +
      '<section class="tone-card table">' +
      '<div class="pbom-pane-bar pbom-no-print">' +
      '<div class="row wrap">' +
      `<input class="tone-input" id="pbomPackSearch" type="search" aria-label="筛选汇总包材" placeholder="筛包材 / 项目 / 产品 / 计划" value="${esc(store.packSearch)}">` +
      `<button type="button" class="tone-btn" data-variant="secondary" data-pack-toggle-details aria-expanded="${store.showPackDetails}">${
        store.showPackDetails
          ? `收起明细 (${calcResult.details.length} 行)`
          : `计算明细 (${calcResult.details.length} 行)`
      }</button>` +
      "</div>" +
      '<div class="row wrap">' +
      `<button type="button" class="tone-btn" data-variant="secondary" data-pack-print ${shown.length ? "" : 'disabled title="没有可打印的物料"'}>打印发料单</button>` +
      '<button type="button" class="tone-btn" data-variant="secondary" data-pack-export>导出 CSV</button>' +
      (onIssuePackagingPick && ledger.canPick
        ? `<button type="button" class="tone-btn" data-variant="secondary" data-pack-pick-issue ${canPickDispatch ? "" : "disabled"} title="${esc(pickHint)}">下发领料单 (PDA)</button>`
        : "") +
      (onDirectIssuePackaging && ledger.canPackIssue
        ? `<button type="button" class="tone-btn primary" data-variant="primary" data-pack-direct-issue ${canDirectIssue ? "" : "disabled"}>确认发料 / 已配料${pendingIssuePlans.length ? ` (${pendingIssuePlans.length})` : ""}</button>`
        : "") +
      "</div></div>" +
      (pendingIssuePlans.length < selectedPlans.length
        ? `<div style="padding:8px 14px;border-bottom:1px solid var(--hair);font-size:12px;color:var(--muted)">已选 ${selectedPlans.length} 张计划，其中 <b>${selectedPlans.length - pendingIssuePlans.length}</b> 张已配料、待拣或完工，本次发料仅处理剩余 <b>${pendingIssuePlans.length}</b> 张。</div>`
        : "") +
      '<div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr>' +
      "<th>包材 / 规格</th>" +
      '<th class="center-col">单位</th>' +
      '<th class="pbom-no-print">类别 / 规则</th>' +
      '<th class="num-col pack-total">应领</th>' +
      '<th class="num-col pbom-no-print">理论 / 余量</th>' +
      '<th class="num-col pbom-no-print">台账 / 可用</th>' +
      '<th class="num-col pbom-no-print">缺口</th>' +
      "<th>库位</th>" +
      '<th class="pack-usage">领用项目 / 产品</th>' +
      '<th class="pbom-print-only">实发 / 签名</th>' +
      "</tr></thead><tbody>" +
      (shown.length
        ? shown
            .map((t) => {
              const exp = store.packExpanded.has(t.key);
              const ruleTag =
                t.ruleKind === "mixed"
                  ? tag("整箱+比例", "purple")
                  : t.ruleKind === "box"
                    ? tag("按整箱", "green")
                    : tag("按比例包材", "blue");
              return (
                `<tr data-pack-expand="${esc(t.key)}" tabindex="0">` +
                `<td><div class="cell-primary"><b>${copyUnit(t.code, `<span class="mono">${highlightMatch(t.code, store.packSearch)}</span>`)}</b><small>${highlightMatch(t.name, store.packSearch)} · ${esc(t.sites.join(" / "))}${t.spec ? " · " + highlightMatch(t.spec, store.packSearch) : ""}</small></div></td>` +
                `<td class="center-col muted">${esc(t.unit || "—")}</td>` +
                `<td class="pbom-no-print">${ruleTag}</td>` +
                `<td class="num-col pack-total"><b>${fmtNum(t.need)}</b>${t.credited ? `<small>已领抵扣 ${fmtNum(t.credited)}</small>` : ""}</td>` +
                `<td class="num-col pbom-no-print">${fmtNum(t.theoretical)}${
                  t.roundExtra > 0
                    ? `<small class="inv-delta-pos">余 +${fmtNum(t.roundExtra)}</small>`
                    : ""
                }</td>` +
                `<td class="num-col pbom-no-print">${
                  t.linked
                    ? `${fmtNum(t.ledgerStock)}<small class="muted">可用 ${fmtNum(t.freeAvail)}</small>`
                    : '<span class="muted">未建档</span>'
                }</td>` +
                `<td class="num-col pbom-no-print">${
                  !t.linked
                    ? '<span class="muted">—</span>'
                    : t.shortage > 0
                      ? `<span class="inv-delta-neg">缺 ${fmtNum(t.shortage)}</span>`
                      : tag("充足", "green")
                }</td>` +
                `<td><small>${esc(t.bins.slice(0, 3).join("、") || "—")}</small></td>` +
                `<td class="pack-usage">${packUsage(t)}<button type="button" class="tone-btn flat pbom-no-print" data-variant="ghost">${exp ? "收起" : `查看 ${t.planIds.length} 张计划`}</button></td>` +
                `<td class="pbom-print-only"><span class="pack-sign-line"></span></td></tr>` +
                (exp
                  ? `<tr class="pbom-expand-row pbom-no-print"><td colspan="9"><div class="scroll"><table><thead><tr><th>计划单号</th><th>开工日</th><th>项目 / 产品</th><th class="num-col">待产数</th><th>规则 / 公式</th><th class="num-col">需求量</th></tr></thead><tbody>` +
                    t.details
                      .map(
                        (d) =>
                          `<tr><td class="mono">${esc(d.planId)}</td><td>${esc(d.startDate)}</td><td>${esc(d.project)} · ${esc(d.product_name)} <small class="mono">${esc(d.sku)}</small></td><td class="num-col">${fmtNum(d.planQty)}</td><td>${tag(d.ruleLabel, d.isBox ? "green" : "blue")} <span class="pbom-formula">${esc(d.formula)}</span></td><td class="num-col"><b>${fmtNum(d.need)}</b></td></tr>`,
                      )
                      .join("") +
                    "</tbody></table></div></td></tr>"
                  : "")
              );
            })
            .join("")
        : '<tr><td colspan="9" class="empty tone-empty-td"><div class="tone-empty-well tone-empty-cell">当前筛选下无包装物料</div></td></tr>') +
      "</tbody></table></div></section>" +
      (store.showPackDetails
        ? `<section id="pbomPackDetails" class="tone-card table pbom-no-print">` +
          `<div class="pbom-pane-bar"><h2>包装配料计算明细 · ${calcResult.details.length} 行</h2>` +
          '<button type="button" class="tone-btn flat" data-variant="ghost" data-pack-toggle-details>收起</button></div>' +
          '<div class="table-scroll tone-table-wrap tone-scrollbar"><table><thead><tr><th>计划单号</th><th>开工日</th><th>项目</th><th>产品</th><th class="num-col">待产数</th><th>包材编码</th><th>包材名称</th><th>规则 / 公式</th><th class="num-col">BOM 需求</th></tr></thead><tbody>' +
          calcResult.details
            .map(
              (d) =>
                `<tr><td class="mono">${esc(d.planId)}</td><td>${esc(d.startDate)}</td><td>${esc(d.project)}</td><td>${esc(d.product_name)} <small class="mono">${esc(d.sku)}</small></td><td class="num-col">${fmtNum(d.planQty)}</td><td class="mono">${esc(d.component_sku)}</td><td>${esc(d.component_name)}</td><td>${tag(d.ruleLabel, d.isBox ? "green" : "blue")} <span class="pbom-formula">${esc(d.formula)}</span></td><td class="num-col"><b>${fmtNum(d.need)}</b>${d.unit ? " " + esc(d.unit) : ""}</td></tr>`,
            )
            .join("") +
          "</tbody></table></div></section>"
        : "");

    const pSearch = resEl.querySelector("#pbomPackSearch");
    if (pSearch) {
      let composing = false;
      let tmr = null;
      pSearch.addEventListener("compositionstart", () => {
        composing = true;
      });
      pSearch.addEventListener("compositionend", () => {
        composing = false;
        store.packSearch = pSearch.value;
        patchPackResults();
      });
      pSearch.addEventListener("input", () => {
        if (composing) return;
        clearTimeout(tmr);
        tmr = setTimeout(() => {
          store.packSearch = pSearch.value;
          patchPackResults();
        }, 150);
      });
    }
  }

  /* ================= 弹窗：编辑 / 新增 / 复制 BOM ================= */
  function openEditor(mode, row = null, presetProd = null) {
    const isEdit = mode === "edit";
    const isClone = mode === "clone";
    const base = isEdit
      ? row
      : isClone
        ? {
            // Preserve component & denominator for multi-segment wire entry.
            ...row,
            id: undefined,
            seq: (Number(row.seq) || 0) + 1,
            note: "",
          }
        : presetProd
          ? {
              seq: presetProd.lines.length + 1,
              project: presetProd.project,
              customer_code: presetProd.customer_code,
              sku: presetProd.sku,
              product_name: presetProd.product_name,
              site: presetProd.lines.find((l) => l.site)?.site || "",
              component_sku: "",
              component_name: "",
              spec: "",
              material_attr: "",
              unit: "",
              numerator: "",
              denominator: 1,
              note: "",
            }
          : {
              seq: 1,
              project: store.navProject || "",
              customer_code: "",
              sku: "",
              product_name: "",
              site: "",
              component_sku: "",
              component_name: "",
              spec: "",
              material_attr: "",
              unit: "",
              numerator: "",
              denominator: 1,
              note: "",
            };

    const initialMode = Number(base.denominator) > 1 ? "box" : "piece";
    const compCatalog = getComponentCatalog();
    const projectList = [...new Set(catalog.projects)];
    const siteList = [...new Set([...sites, ...rows.map((r) => r.site)].filter(Boolean))];
    const compOptions = [...compCatalog.values()]
      .slice(0, 800)
      .map((c) => `<option value="${esc(c.sku)}">${esc(c.name)}${c.spec ? " · " + esc(c.spec) : ""}</option>`)
      .join("");

    const title = isEdit
      ? "编辑 BOM 明细"
      : isClone
        ? "复制新增 BOM 明细"
        : "新增 BOM 明细";

    const html =
      '<div class="stack" style="gap:14px">' +
      '<div style="display:grid;gap:8px"><small class="muted"><strong>① 产品归属</strong></small>' +
      '<div class="pair">' +
      field("项目 *", "project", "text", base.project, 'list="pbomProjectsList" placeholder="例如：C10 / CDX706"') +
      optionalField("客户编码", "customer_code", "text", base.customer_code || "", 'placeholder="选填"') +
      "</div>" +
      '<div class="pair">' +
      field("产品编码 (SKU) *", "sku", "text", base.sku, 'placeholder="例如：AA02-01FL101-02"') +
      field("产品名称 *", "product_name", "text", base.product_name, 'placeholder="例如：总成名称"') +
      "</div>" +
      '<div class="pair">' +
      optionalField("默认仓库", "site", "text", base.site || "", 'list="pbomSitesList" placeholder="选填"') +
      optionalField("序号", "seq", "number", base.seq || 0, 'min="0" step="1"') +
      "</div></div>" +
      '<div style="display:grid;gap:8px"><small class="muted"><strong>② 子件物料信息</strong>（选已有编码自动带出名称/规格/单位）</small>' +
      '<div class="pair">' +
      optionalField("子项物料编码", "component_sku", "text", base.component_sku || "", 'list="pbomCompList" placeholder="搜或填物料编码"') +
      optionalField("物料名称", "component_name", "text", base.component_name || "", 'placeholder="选编码自动填充"') +
      "</div>" +
      '<div class="pair">' +
      optionalField("规格型号", "spec", "text", base.spec || "", 'placeholder="选填"') +
      optionalField("单位", "unit", "text", base.unit || "", 'placeholder="Pcs / M / KG"') +
      "</div>" +
      '<div class="pair">' +
      optionalField("物料属性", "material_attr", "text", base.material_attr || "", 'placeholder="如：外购 / 原料"') +
      optionalField("备注（线号/裁线说明）", "note", "text", base.note || "", 'placeholder="多段电线建议填段号/长度"') +
      "</div></div>" +
      '<div style="display:grid;gap:8px"><small class="muted"><strong>③ 计料规则</strong></small>' +
      '<div class="seg-control tone-segmented full" id="pbomRuleSeg">' +
      `<label><input type="radio" name="_ruleMode" value="piece" ${initialMode === "piece" ? "checked" : ""}>按件直耗（分母 = 1）</label>` +
      `<label><input type="radio" name="_ruleMode" value="box" ${initialMode === "box" ? "checked" : ""}>按整箱包装规则（分母 &gt; 1）</label>` +
      "</div>" +
      '<div class="pair">' +
      `<label class="tone-field"><span id="pbomNumLabel">${initialMode === "box" ? "每箱耗用数量（分子）" : "单件耗用数量（分子）"}</span><input class="tone-input" name="numerator" type="number" min="0" step="any" value="${esc(base.numerator === "" ? "" : base.numerator)}"></label>` +
      `<label class="tone-field"><span id="pbomDenLabel">${initialMode === "box" ? "每箱装产品数（分母 > 1）" : "分母用量（直耗固定为 1）"}</span><input class="tone-input" name="denominator" type="number" min="0.0001" step="any" value="${esc(base.denominator || 1)}" ${initialMode === "piece" ? "readonly" : ""}></label>` +
      "</div>" +
      '<div class="pbom-preview" id="pbomRulePreview"></div>' +
      '<div class="notice warn tone-alert pbom-duplicate" data-tone="warning" id="pbomDuplicate" hidden>' +
      '<div role="status"></div><label class="check"><input type="checkbox">已核对，确认各行用量需要累加</label></div>' +
      "</div>" +
      `<datalist id="pbomProjectsList">${projectList.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>` +
      `<datalist id="pbomSitesList">${siteList.map((st) => `<option value="${esc(st)}"></option>`).join("")}</datalist>` +
      `<datalist id="pbomCompList">${compOptions}</datalist>` +
      "</div>";

    let curMode = initialMode;
    let updatePreview = () => {};

    const cleanAndNormalize = (data) => {
      const payload = normalizeProductBomRow({
        ...data,
        seq: Number.isFinite(data.seq) ? data.seq : 0,
        numerator: Number.isFinite(data.numerator) ? data.numerator : 0,
        denominator: Number.isFinite(data.denominator) ? data.denominator : 1,
      });

      if (checkDuplicate(payload) && !ack.checked) {
        ack.focus();
        throw Error("该子项编码重复，请核对各行用量后确认。");
      }
      return payload;
    };

    show(
      title,
      html,
      async (data) => {
        const payload = cleanAndNormalize(data);
        if (isEdit) {
          const res = await api.update(row.id, payload);
          flashRowId = res.row.id;
          applyLocal("update", res.row);
          if (toast) toast("已更新 BOM 明细");
        } else {
          const res = await api.create(payload);
          flashRowId = res.row.id;
          applyLocal("create", res.row);
          if (toast) toast("已新增 BOM 明细");
        }
        closeDialog();
      },
      isEdit ? "保存修改" : "确认新增",
      !isEdit
        ? {
            saveAndContinueLabel: "保存并继续新增",
            saveAndContinue: async (data, form) => {
              const payload = cleanAndNormalize(data);
              const res = await api.create(payload);
              flashRowId = res.row.id;
              applyLocal("create", res.row);
              if (toast) toast("已新增子件，可继续录入下一条", { type: "success" });
              // Keep product/project context, increment seq, clear component fields
              const seqEl = form.querySelector('[name="seq"]');
              if (seqEl) seqEl.value = String((Number(payload.seq) || 0) + 1);
              for (const k of ["component_sku", "component_name", "spec", "unit", "material_attr", "note", "numerator"]) {
                const el = form.querySelector(`[name="${k}"]`);
                if (el) el.value = "";
              }
              const denEl = form.querySelector('[name="denominator"]');
              if (denEl) denEl.value = curMode === "box" ? (Number(payload.denominator) > 1 ? String(payload.denominator) : "72") : "1";
              updatePreview();
              form.querySelector('[name="component_sku"]')?.focus();
            },
          }
        : {},
    );

    const compInp = dialog.querySelector('[name="component_sku"]');
    const nameInp = dialog.querySelector('[name="component_name"]');
    const specInp = dialog.querySelector('[name="spec"]');
    const unitInp = dialog.querySelector('[name="unit"]');
    const numInp = dialog.querySelector('[name="numerator"]');
    const denInp = dialog.querySelector('[name="denominator"]');
    const numLbl = dialog.querySelector("#pbomNumLabel");
    const denLbl = dialog.querySelector("#pbomDenLabel");
    const prevEl = dialog.querySelector("#pbomRulePreview");

    const warning = dialog.querySelector("#pbomDuplicate");
    const ack = warning.querySelector("input");
    const form = compInp.form;
    function checkDuplicate(candidate) {
      const prod = catalog.byKey.get(productKey(candidate.project, candidate.sku, candidate.customer_code));
      const code = candidate.component_sku.trim().toUpperCase();
      const others = prod?.lines.filter(l => (!isEdit || l.id !== row.id) &&
        l.component_sku.toUpperCase() === code) || [];
      const group = duplicateComponents([...others, candidate]).get(code);
      const message = group ? "同一产品下编码重复，保存后将累加用量。<br>" + duplicateText(group) : "";
      if (warning.dataset.message !== message) {
        warning.dataset.message = message;
        warning.querySelector('[role="status"]').innerHTML = message;
        ack.checked = false;
      }
      warning.hidden = !group;
      return !!group;
    }
    function previewDuplicate() {
      const values = Object.fromEntries(new FormData(form));
      checkDuplicate({ ...values, seq: Number(values.seq), numerator: Number(values.numerator),
        denominator: Number(values.denominator), unit: values.unit.trim() });
    }
    for (const name of ["project", "sku", "customer_code", "component_sku", "seq"])
      form.elements.namedItem(name).addEventListener("input", previewDuplicate);

    updatePreview = () => {
      previewDuplicate();
      const n = Number(numInp.value);
      const d = Number(denInp.value);
      const u = unitInp.value.trim();
      if (!Number.isFinite(n) || n < 0 || !Number.isFinite(d) || d <= 0) {
        prevEl.className = "pbom-preview warn";
        prevEl.textContent = "请输入有效的分子（≥0）和分母（>0）数值。";
        return;
      }
      if (d > 1) {
        const samples = [1, 50, 100, 200]
          .map((q) => {
            const boxes = ceilSafe(q / d);
            return `${q}件→${boxes}箱(${fmtNum(round4(boxes * n))}${u})`;
          })
          .join(" ｜ ");
        const maybeSwapped = n > d;
        prevEl.className = "pbom-preview" + (maybeSwapped ? " warn" : "");
        prevEl.innerHTML =
          `试算（按整箱向上取整）：${esc(samples)}` +
          (maybeSwapped
            ? "<br><strong>⚠️ 提醒：当前分子大于分母，请确认是否将“每箱装产品数（分母）”与“每箱用量（分子）”填反。</strong>"
            : "");
      } else {
        const samples = [1, 50, 100]
          .map((q) => `${q}件→${fmtNum(round4(q * n))}${u}`)
          .join(" ｜ ");
        prevEl.className = "pbom-preview";
        prevEl.textContent = `试算（按件直耗）：${samples}`;
      }
    };

    dialog.querySelectorAll('input[name="_ruleMode"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        curMode = radio.value;
        if (curMode === "box") {
          numLbl.textContent = "每箱耗用数量（分子）";
          denLbl.textContent = "每箱装产品数（分母 > 1）";
          denInp.readOnly = false;
          if (Number(denInp.value) <= 1) denInp.value = "72";
        } else {
          numLbl.textContent = "单件耗用数量（分子）";
          denLbl.textContent = "分母用量（直耗固定为 1）";
          denInp.value = "1";
          denInp.readOnly = true;
        }
        updatePreview();
      });
    });

    compInp?.addEventListener("change", () => {
      const hit = compCatalog.get(compInp.value.trim().toUpperCase());
      if (hit) {
        if (!nameInp.value.trim()) nameInp.value = hit.name;
        if (!specInp.value.trim()) specInp.value = hit.spec;
        if (!unitInp.value.trim()) unitInp.value = hit.unit;
      }
      updatePreview();
    });
    numInp?.addEventListener("input", updatePreview);
    denInp?.addEventListener("input", updatePreview);
    unitInp?.addEventListener("input", updatePreview);
    updatePreview();
    if (isClone) numInp?.focus();
  }

  function confirmDelete(row) {
    show(
      "删除 BOM 明细",
      notice(
        `确认删除 <strong>${esc(row.project)} · ${esc(row.product_name)}</strong> 的子件 <strong>${esc(row.component_sku || "（空子件）")} ${esc(row.component_name || "")}</strong>？`,
      ),
      async () => {
        await api.remove(row.id);
        applyLocal("delete", row.id);
        if (toast) toast("已删除 BOM 明细");
        closeDialog();
      },
      "确认删除",
    );
  }

  function confirmBatchDelete() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const selRows = rows.filter((r) => selectedIds.has(r.id));
    const prods = [...new Set(selRows.map((r) => `${r.project}/${r.product_name}`))].slice(0, 5);
    show(
      "批量删除 BOM 明细",
      notice(
        `确认删除已勾选的 <strong>${ids.length}</strong> 条明细？<br>涉及产品：${esc(prods.join("、"))}${selRows.length > prods.length ? " 等" : ""}`,
      ),
      async () => {
        const res = await api.batchDelete(ids);
        applyLocal("batchDelete", ids);
        if (toast) toast(`已批量删除 ${res?.deleted ?? ids.length} 条记录`);
        closeDialog();
      },
      "确认批量删除",
    );
  }

  function openPastePlansModal() {
    show(
      "批量粘贴排产计划",
      notice("每行一条，支持从 Excel 复制两列：<strong>产品编码（或客户编码）</strong> + Tab/逗号/空格 + <strong>计划数量（正整数）</strong>。") +
        '<label class="tone-field">粘贴内容<textarea class="tone-input" name="raw" rows="8" placeholder="AA02-01FL101-02\t400\nAF06-C126002-01\t180"></textarea></label>',
      async ({ raw }) => {
        const lines = String(raw || "")
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (!lines.length) throw Error("请先粘贴至少一行排产数据");
        const skuLookup = new Map();
        for (const pr of catalog.products) {
          if (pr.sku) skuLookup.set(pr.sku.toUpperCase(), pr.key);
          if (pr.customer_code) skuLookup.set(pr.customer_code.toUpperCase(), pr.key);
        }
        const added = [];
        const skipped = [];
        for (const line of lines) {
          const [code, qtyStr] = line.split(/[\t,，\s]+/);
          const key = skuLookup.get((code || "").toUpperCase());
          const q = Number(qtyStr);
          if (!key || !Number.isInteger(q) || q <= 0) {
            skipped.push(line);
            continue;
          }
          added.push({ key, qty: String(q) });
        }
        if (!added.length) throw Error("未能识别出有效的编码和正整数数量");
        store.plans = [
          ...store.plans.filter((p) => p.key),
          ...added,
        ];
        saveDraftPlans(store.plans);
        closeDialog();
        patchPlanList();
        patchCalcResults();
        if (toast)
          toast(
            `已导入 ${added.length} 条计划` +
              (skipped.length ? `，忽略 ${skipped.length} 行未匹配` : ""),
          );
      },
      "解析并加入",
    );
  }

  function importFromProductionPlans() {
    const { plans } = getLedgerSnapshot();
    const active = plans.filter((p) => (p.left ?? p.qty - p.done) > 0);
    if (!active.length) {
      if (toast) toast("当前没有未完工的生产计划");
      return;
    }
    const added = [];
    for (const p of active) {
      let matched = null;
      if (p.sku) {
        matched = catalog.products.find(
          (pr) =>
            pr.sku.toUpperCase() === p.sku.toUpperCase() &&
            (!p.project || pr.project === p.project),
        );
      }
      if (!matched && p.productName) {
        matched = catalog.products.find((pr) => pr.product_name === p.productName);
      }
      if (matched) {
        added.push({
          key: matched.key,
          qty: String(Math.floor(p.left ?? p.qty - p.done)),
        });
      }
    }
    if (!added.length) {
      if (toast) toast("未找到与当前生产计划匹配的 BOM 产品");
      return;
    }
    store.plans = [...store.plans.filter((p) => p.key), ...added];
    saveDraftPlans(store.plans);
    patchPlanList();
    patchCalcResults();
    if (toast) toast(`已从生产计划导入 ${added.length} 条排产`);
  }

  /* ================= 单一事件委托 ================= */
  shell.addEventListener("pointerdown", (e) => {
    if (e.target.closest("[data-pbom-sel]")) {
      lastShiftState = Boolean(e.shiftKey);
    }
  });

  shell.addEventListener("change", (e) => {
    const packPlanCb = e.target.closest("[data-pack-plan]");
    if (packPlanCb) {
      const pid = packPlanCb.dataset.packPlan;
      if (packPlanCb.checked) store.packSelectedPlanIds.add(pid);
      else store.packSelectedPlanIds.delete(pid);
      patchPackPlanList();
      patchPackResults();
      return;
    }
    const selCb = e.target.closest("[data-pbom-sel]");
    if (selCb) {
      const id = Number(selCb.dataset.pbomSel);
      const checked = selCb.checked;
      if (lastShiftState && lastCheckedId != null && lastCheckedId !== id) {
        const tbody = selCb.closest("tbody") || shell;
        const boxes = [...tbody.querySelectorAll("[data-pbom-sel]")];
        const a = boxes.findIndex((b) => Number(b.dataset.pbomSel) === lastCheckedId);
        const b = boxes.findIndex((b) => Number(b.dataset.pbomSel) === id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          for (let i = lo; i <= hi; i++) {
            const box = boxes[i];
            const bid = Number(box.dataset.pbomSel);
            box.checked = checked;
            if (checked) selectedIds.add(bid);
            else selectedIds.delete(bid);
          }
        } else {
          if (checked) selectedIds.add(id);
          else selectedIds.delete(id);
        }
      } else {
        if (checked) selectedIds.add(id);
        else selectedIds.delete(id);
      }
      lastCheckedId = id;
      lastShiftState = false;
      patchBulkBar(shell.querySelector('[data-slot="detail-bulk"]'));
      patchBulkBar(shell.querySelector('[data-slot="flat-bulk"]'));
    }
  });

  shell.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && selectedIds.size && !e.target.closest("input,textarea")) {
      selectedIds.clear();
      patchActiveTab();
      return;
    }
    const tabBtn = e.target.closest("[data-pbom-tab]");
    if (tabBtn && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const order = ["bom", "flat", "calc", "pack"];
      const idx = order.indexOf(store.tab);
      const next = order[(idx + (e.key === "ArrowRight" ? 1 : -1) + order.length) % order.length];
      store.tab = next;
      patchActiveTab();
      shell.querySelector(`[data-pbom-tab="${next}"]`)?.focus();
      return;
    }
    const prodItem = e.target.closest(".pbom-prod-item");
    if (prodItem && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const items = [...shell.querySelectorAll('[data-slot="nav-list"] .pbom-prod-item')];
      const idx = items.indexOf(prodItem);
      const nextIdx = e.key === "ArrowDown" ? idx + 1 : idx - 1;
      const nextEl = items[nextIdx];
      if (nextEl) {
        store.selectedProductKey = nextEl.dataset.pbomProd;
        store.detailSearch = "";
        store.detailMode = "";
        items.forEach((el) => el.classList.toggle("is-active", el === nextEl));
        nextEl.focus();
        nextEl.scrollIntoView?.({ block: "nearest" });
        patchBomDetail();
      }
      return;
    }
    const noteEl = e.target.closest("[data-pbom-edit-note]");
    if (noteEl && (e.key === "Enter" || e.key === " ") && !noteEl.querySelector("input")) {
      e.preventDefault();
      noteEl.click();
    }
  });

  shell.addEventListener("click", (e) => {
    const t = e.target;
    const tabBtn = t.closest("[data-pbom-tab]");
    if (tabBtn) {
      store.tab = tabBtn.dataset.pbomTab;
      patchActiveTab();
      return;
    }
    const subBtn = t.closest("[data-pbom-sub]");
    if (subBtn) {
      store.subView = subBtn.dataset.pbomSub;
      mountFlatAndWhere(shell.querySelector('[data-slot="panel-flat"]'));
      onNavigate?.(store.tab, store.subView);
      return;
    }
    if (t.closest("[data-pbom-reload]")) {
      reload(true);
      return;
    }
    if (t.closest("[data-pbom-back]")) {
      onBack?.();
      return;
    }
    const quick = t.closest("[data-pbom-quick]");
    if (quick) {
      store.tab = "flat";
      store.subView = "flat";
      store.flatMode = quick.dataset.pbomQuick;
      store.flatPage = 1;
      patchActiveTab();
      return;
    }
    const pt = t.closest("[data-pbom-proj-toggle]");
    if (pt) {
      const p = pt.dataset.pbomProjToggle;
      if (store.collapsedProjects.has(p)) store.collapsedProjects.delete(p);
      else store.collapsedProjects.add(p);
      patchBomNav();
      return;
    }
    const prodBtn = t.closest("[data-pbom-prod]");
    if (prodBtn) {
      store.selectedProductKey = prodBtn.dataset.pbomProd;
      store.detailSearch = "";
      store.detailMode = "";
      shell.querySelectorAll("[data-pbom-prod]").forEach((el) =>
        el.classList.toggle("is-active", el === prodBtn),
      );
      patchBomDetail();
      return;
    }
    if (t.closest("[data-pbom-add]")) {
      openEditor("create");
      return;
    }
    const addFor = t.closest("[data-pbom-add-for-prod]");
    if (addFor) {
      openEditor("create", null, catalog.byKey.get(addFor.dataset.pbomAddForProd));
      return;
    }
    const addToCalc = t.closest("[data-pbom-add-to-calc]");
    if (addToCalc) {
      const k = addToCalc.dataset.pbomAddToCalc;
      if (!store.plans.some((p) => p.key === k)) {
        const emptyIdx = store.plans.findIndex((p) => !p.key);
        if (emptyIdx >= 0) store.plans[emptyIdx].key = k;
        else store.plans.push({ key: k, qty: "" });
        saveDraftPlans(store.plans);
      }
      store.tab = "calc";
      patchActiveTab();
      if (toast) toast("已加入配料计算，请输入数量");
      return;
    }
    const expProd = t.closest("[data-pbom-export-prod]");
    if (expProd) {
      const prod = catalog.byKey.get(expProd.dataset.pbomExportProd);
      if (prod) {
        exportCsv(
          `BOM_${prod.sku}.csv`,
          ["序", "项目", "客户编码", "产品编码", "产品名称", "子项编码", "物料名称", "规格型号", "单位", "分子", "分母", "计料方式", "备注"],
          prod.lines.map((r) => [
            r.seq,
            r.project,
            r.customer_code,
            r.sku,
            r.product_name,
            r.component_sku,
            r.component_name,
            r.spec,
            r.unit,
            r.numerator,
            r.denominator,
            inferBomRule(r).label,
            r.note,
          ]),
        );
      }
      return;
    }
    const noteEl = t.closest("[data-pbom-edit-note]");
    if (noteEl && canEdit && !noteEl.querySelector("input")) {
      const id = Number(noteEl.dataset.pbomEditNote);
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      const origHtml = noteEl.innerHTML;
      const oldVal = row.note || "";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "inline-input is-text";
      inp.value = oldVal;
      inp.placeholder = "回车保存，Esc 取消";
      noteEl.innerHTML = "";
      noteEl.appendChild(inp);
      inp.focus();
      inp.select();
      let done = false;
      const cancel = () => {
        if (done) return;
        done = true;
        noteEl.innerHTML = origHtml;
      };
      const commit = async () => {
        if (done) return;
        const nextVal = inp.value.trim();
        if (nextVal === oldVal) {
          cancel();
          return;
        }
        done = true;
        inp.disabled = true;
        try {
          const payload = normalizeProductBomRow({ ...row, note: nextVal });
          const res = await api.update(row.id, payload);
          flashRowId = res.row.id;
          applyLocal("update", res.row);
          if (toast) toast("已更新备注", { type: "success" });
        } catch (err) {
          noteEl.innerHTML = origHtml;
          if (toast) toast("更新备注失败：" + (err?.message || "请重试"), { type: "error" });
        }
      };
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        }
      });
      inp.addEventListener("blur", commit);
      return;
    }
    const editBtn = t.closest("[data-pbom-edit]");
    if (editBtn) {
      const row = rows.find((r) => r.id === Number(editBtn.dataset.pbomEdit));
      if (row) openEditor("edit", row);
      return;
    }
    const cloneBtn = t.closest("[data-pbom-clone]");
    if (cloneBtn) {
      const row = rows.find((r) => r.id === Number(cloneBtn.dataset.pbomClone));
      if (row) openEditor("clone", row);
      return;
    }
    const delBtn = t.closest("[data-pbom-del]");
    if (delBtn) {
      const id = Number(delBtn.dataset.pbomDel);
      const box = delBtn.closest(".cell-actions");
      if (!box) return;
      if (!box.dataset.origHtml) box.dataset.origHtml = box.innerHTML;
      box.innerHTML =
        `<span class="popconfirm">删除？` +
        `<button type="button" class="pc-yes" data-pbom-del-ok="${id}">删</button>` +
        `<button type="button" class="pc-no" data-pbom-del-no>取消</button></span>`;
      box.querySelector(".pc-no")?.focus();
      return;
    }
    const delNo = t.closest("[data-pbom-del-no]");
    if (delNo) {
      const box = delNo.closest(".cell-actions");
      if (box && box.dataset.origHtml) {
        box.innerHTML = box.dataset.origHtml;
        delete box.dataset.origHtml;
      }
      return;
    }
    const delOk = t.closest("[data-pbom-del-ok]");
    if (delOk) {
      const id = Number(delOk.dataset.pbomDelOk);
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      delOk.disabled = true;
      const snap = { ...row };
      delete snap.id;
      delete snap.created_at;
      delete snap.updated_at;
      api
        .remove(id)
        .then(() => {
          applyLocal("delete", id);
          if (toast) {
            toast("已删除 BOM 明细", {
              type: "warn",
              actionLabel: "撤销",
              onAction: async () => {
                try {
                  const res = await api.create(normalizeProductBomRow(snap));
                  flashRowId = res.row.id;
                  applyLocal("create", res.row);
                  toast("已恢复被删除的明细", { type: "success" });
                } catch (err) {
                  toast("撤销失败：" + (err?.message || "请重试"), { type: "error" });
                }
              },
            });
          }
        })
        .catch((err) => {
          delOk.disabled = false;
          if (toast) toast("删除失败：" + (err?.message || "请重试"), { type: "error" });
        });
      return;
    }
    if (t.closest("[data-pbom-clear-sel]")) {
      selectedIds.clear();
      patchActiveTab();
      return;
    }
    if (t.closest("[data-pbom-batch-del]")) {
      confirmBatchDelete();
      return;
    }
    // Calc actions
    const fillBtn = t.closest("[data-fill-qty]");
    if (fillBtn) {
      const [idxStr, qtyStr] = String(fillBtn.dataset.fillQty || "").split(":");
      const idx = Number(idxStr);
      if (Number.isInteger(idx) && store.plans[idx] && qtyStr) {
        store.plans[idx].qty = qtyStr;
        saveDraftPlans(store.plans);
        patchPlanList();
        patchCalcResults();
        if (toast) toast(`已调整为 ${qtyStr} 件（整箱）`, { type: "success" });
      }
      return;
    }
    if (t.closest("[data-calc-merge-dups]")) {
      const merged = new Map();
      for (const p of store.plans) {
        if (!p.key) continue;
        const q = Number(p.qty);
        const cur = merged.get(p.key);
        if (cur) {
          const sum = (Number(cur.qty) || 0) + (Number.isFinite(q) && q > 0 ? q : 0);
          cur.qty = sum > 0 ? String(sum) : cur.qty;
        } else {
          merged.set(p.key, { key: p.key, qty: p.qty });
        }
      }
      const next = [...merged.values()];
      store.plans = next.length ? next : [{ key: "", qty: "" }];
      saveDraftPlans(store.plans);
      patchPlanList();
      patchCalcResults();
      if (toast) toast("已合并同类计划产品", { type: "success" });
      return;
    }
    if (t.closest("[data-calc-add]")) {
      store.plans.push({ key: "", qty: "" });
      saveDraftPlans(store.plans);
      patchPlanList();
      return;
    }
    const calcDel = t.closest("[data-calc-del]");
    if (calcDel) {
      const prevPlans = store.plans.map((p) => ({ ...p }));
      store.plans.splice(Number(calcDel.dataset.calcDel), 1);
      if (!store.plans.length) store.plans = [{ key: "", qty: "" }];
      saveDraftPlans(store.plans);
      patchPlanList();
      patchCalcResults();
      if (prevPlans.some((p) => p.key || p.qty) && toast) {
        toast("已移除计划行", {
          type: "info",
          actionLabel: "撤销",
          onAction: () => {
            store.plans = prevPlans;
            saveDraftPlans(prevPlans);
            patchPlanList();
            patchCalcResults();
          },
        });
      }
      return;
    }
    if (t.closest("[data-calc-clear]")) {
      const prevPlans = store.plans.map((p) => ({ ...p }));
      store.plans = [{ key: "", qty: "" }];
      store.calcExpanded.clear();
      store.showCalcDetails = false;
      saveDraftPlans(store.plans);
      patchPlanList();
      patchCalcResults();
      if (prevPlans.some((p) => p.key || p.qty) && toast) {
        toast("已清空排产计划", {
          type: "info",
          actionLabel: "撤销",
          onAction: () => {
            store.plans = prevPlans;
            saveDraftPlans(prevPlans);
            patchPlanList();
            patchCalcResults();
          },
        });
      }
      return;
    }
    if (t.closest("[data-calc-paste]")) {
      openPastePlansModal();
      return;
    }
    if (t.closest("[data-calc-import-plans]")) {
      importFromProductionPlans();
      return;
    }
    const vb = t.closest("[data-calc-view-bom]");
    if (vb) {
      store.selectedProductKey = vb.dataset.calcViewBom;
      store.tab = "bom";
      patchActiveTab();
      return;
    }
    const cf = t.closest("[data-calc-filter]");
    if (cf) {
      store.calcFilter = cf.dataset.calcFilter;
      patchCalcResults();
      return;
    }
    if (t.closest("[data-calc-toggle-details]")) {
      store.showCalcDetails = !store.showCalcDetails;
      patchCalcResults();
      if (store.showCalcDetails) {
        shell
          .querySelector("#pbomCalcDetails")
          ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
      }
      return;
    }
    if (t.closest("[data-calc-print]")) {
      window.print();
      return;
    }
    if (t.closest("[data-calc-go-pick]")) {
      onOpenPick?.();
      return;
    }
    const expRow = t.closest("[data-calc-expand]");
    if (expRow && !t.closest("a,input")) {
      const k = expRow.dataset.calcExpand;
      if (store.calcExpanded.has(k)) store.calcExpanded.delete(k);
      else store.calcExpanded.add(k);
      patchCalcResults();
      return;
    }
    if (t.closest("[data-calc-export-totals]") || t.closest("[data-calc-export-details]")) {
      try {
        const { activePlans } = getActiveCalcPayload();
        const res = calculateUnifiedBom(catalog, activePlans);
        if (t.closest("[data-calc-export-totals]")) {
          const enriched = enrichTotalsWithInventory(res);
          exportCsv(
            "BOM配料汇总单.csv",
            ["子项物料编码", "物料名称", "规格型号", "单位", "应领总量", "理论净耗", "取整余量", "当前台账", "未分配可用", "预估缺口", "库位号", "涉及项目", "明细行数", "实发数量", "复核签名"],
            enriched.map((x) => [
              x.code,
              x.name,
              x.spec,
              x.unit,
              x.need,
              x.theo,
              x.roundExtra,
              x.ledgerStock ?? "",
              x.freeAvail ?? "",
              x.shortage ?? "",
              x.bins.join(" / "),
              x.projects.join(" / "),
              x.lines,
              "",
              "",
            ]),
          );
        } else {
          exportCsv(
            "BOM用料明细.csv",
            ["项目", "客户编码", "产品编码", "产品名称", "计划量", "序", "子项编码", "物料名称", "规格型号", "单位", "分子", "分母", "计料方式", "公式", "备注", "需求量"],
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
              d.note,
              d.need,
            ]),
          );
        }
      } catch (err) {
        if (toast) toast("导出失败：" + (err?.message || "请检查输入数量"));
      }
      return;
    }
    // Packaging batching actions
    if (t.closest("[data-pack-open-matrix]")) {
      onOpenPlanMatrix?.();
      return;
    }
    if (t.closest("[data-pack-select-all]")) {
      const { allPlans, metaById } = getPackPlansMeta();
      const filtered = getPackFilteredPlans(allPlans, metaById);
      for (const p of filtered) {
        if (metaById.get(p.id)?.details.length) store.packSelectedPlanIds.add(p.id);
      }
      patchPackPlanList();
      patchPackResults();
      return;
    }
    if (t.closest("[data-pack-clear-sel]")) {
      store.packSelectedPlanIds.clear();
      patchPackPlanList();
      patchPackResults();
      return;
    }
    const packFilterBtn = t.closest("[data-pack-filter]");
    if (packFilterBtn) {
      store.packFilter = packFilterBtn.dataset.packFilter;
      patchPackResults();
      return;
    }
    if (t.closest("[data-pack-toggle-details]")) {
      store.showPackDetails = !store.showPackDetails;
      patchPackResults();
      if (store.showPackDetails) {
        shell
          .querySelector("#pbomPackDetails")
          ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
      }
      return;
    }
    if (t.closest("[data-pack-print]")) {
      window.print();
      return;
    }
    const packExpRow = t.closest("[data-pack-expand]");
    if (packExpRow && !t.closest("a,input")) {
      const k = packExpRow.dataset.packExpand;
      if (store.packExpanded.has(k)) store.packExpanded.delete(k);
      else store.packExpanded.add(k);
      patchPackResults();
      return;
    }
    if (t.closest("[data-pack-export]")) {
      const { ledger, calcResult } = getCurrentPackSelection();
      const enriched = enrichPackTotals(calcResult, ledger);
      exportCsv(
        "包装配料汇总单.csv",
        ["包材编码", "包材名称", "规格型号", "单位", "计料类别", "应领数量", "已领抵扣", "理论净耗", "取整余量", "当前台账", "未分配可用", "库存缺口", "推荐库位", "关联计划", "涉及项目", "实发数量", "复核签名"],
        enriched.map((x) => [
          x.code,
          x.name,
          x.spec,
          x.unit,
          x.ruleKind === "mixed" ? "整箱+比例" : x.ruleKind === "box" ? "按整箱" : "按比例包材",
          x.need,
          x.credited,
          x.theoretical,
          x.roundExtra,
          x.ledgerStock ?? "",
          x.freeAvail ?? "",
          x.shortage ?? "",
          x.bins.join(" / "),
          x.planIds.join(" / "),
          x.projects.join(" / "),
          "",
          "",
        ]),
      );
      return;
    }
    const dispatch = t.closest("[data-pack-pick-issue]");
    if (dispatch || t.closest("[data-pack-direct-issue]")) {
      const { selectedPlans, ledger } = getCurrentPackSelection();
      const pending = selectedPlans.filter((p) => packStatusOf(p) === "待配料" && p.left > 0);
      if (!pending.length) {
        toast?.("没有待配料的未完工计划");
        return;
      }
      const totals = enrichPackTotals(calculatePackagingForPlans(catalog, pending, ledger.packMaterials), ledger)
        .filter((t) => t.need > 0);
      if (dispatch) onIssuePackagingPick?.(pending, totals);
      else onDirectIssuePackaging?.(pending, totals);
    }
  });

  if (hasSeedRows) {
    ensureSelectedProduct();
    mountShell();
  }
  reload(false);
  return {
    isAlive,
    setView(tab, subView = "flat") {
      if (!isAlive()) return false;
      store.tab =
        tab === "calc" || tab === "pack" || tab === "flat" ? tab : "bom";
      if (subView === "where" || subView === "flat") store.subView = subView;
      if (!loading && !loadError) patchActiveTab(false);
      return true;
    },
    refreshPlans() {
      if (!isAlive() || loading || loadError) return false;
      if (store.tab === "pack") {
        patchPackPlanList();
        patchPackResults();
      }
      return true;
    },
  };
}
