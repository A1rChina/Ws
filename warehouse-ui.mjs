import { activePick, issueBalances } from "./material-issues.mjs";
import { packagingCodes } from "./product-bom.mjs";
import {
  BrowserMultiFormatReader,
  BrowserQRCodeSvgWriter,
} from "@zxing/library";
import {
  locationTypes,
  inboundTypes,
  outboundTypes,
  ensureWarehouseCollections,
  binStockTotal,
  locationUsed,
  findLocationByScan,
  day,
  key,
} from "./domain.mjs";

const qrWriter = new BrowserQRCodeSvgWriter();

const escapeHtml = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function barcodeSvg(raw, label = "") {
  const text = String(raw || "").trim() || "0000";
  const safeText = escapeHtml(text);
  let svgHtml = "";
  try {
    const svg = qrWriter.write(text, 128, 128);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "二维码 " + text);
    svgHtml = svg.outerHTML;
  } catch {
    svgHtml = `<div>${safeText}</div>`;
  }
  return (
    `<div class="whBarcode">` +
    svgHtml +
    `<div class="whBarcodeText">${safeText}</div>` +
    (label ? `<div class="whBarcodeSub">${label}</div>` : "") +
    `</div>`
  );
}

export function warehouseStatus({ s, site, fmt }) {
  ensureWarehouseCollections(s);
  const locs = s.whLocations.filter((l) => !site || l.site === site);
  const activeLocs = locs.filter((l) => l.active).length;
  const stocks = s.whStocks.filter((w) => !site || w.site === site);
  const binTotal = stocks.reduce((n, w) => n + (w.qty || 0), 0);
  const items = s.items.filter((i) => !site || i.site === site);
  const ledgerTotal = items.reduce((n, i) => n + (i.stock || 0), 0);
  const unbinned = Math.max(0, ledgerTotal - binTotal);
  const today = day();
  const allDocs = s.whDocs.filter((doc) => !site || doc.site === site);
  const todayDocs = allDocs.filter(
    (doc) => (doc.time || "").slice(0, 10) === today,
  );
  return (
    '<div class="pack-meta wh-meta" aria-label="仓储数据概览">' +
    `<span class="pack-meta-item" title="启用库位 / 共 ${locs.length} 个货位">库位 <b>${activeLocs}</b>/${locs.length}</span>` +
    '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
    `<span class="pack-meta-item" title="库位库存 / 台账总计 ${fmt(ledgerTotal)}">库存 <b>${fmt(binTotal)}</b>/${fmt(ledgerTotal)}</span>` +
    '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
    (unbinned
      ? `<span class="pack-meta-item pack-meta-warn" title="可通过「入库上架」分配库位"><i></i>未上架 <b>${fmt(unbinned)}</b></span>`
      : '<span class="pack-meta-item pack-meta-ok" title="台账已全部对应库位"><i></i>已全部上架</span>') +
    '<span class="pack-meta-sep" aria-hidden="true">·</span>' +
    `<span class="pack-meta-item" title="累计流水 ${allDocs.length} 笔">今日单据 <b>${todayDocs.length}</b></span>` +
    "</div>"
  );
}

export function warehouseRows({ s, whTab, site, esc, fmt, tag }) {
  ensureWarehouseCollections(s);
  const locMap = new Map(s.whLocations.map((l) => [l.id, l]));
  const itemMap = new Map(s.items.map((i) => [key(i.site, i.sku), i]));

  if (whTab === "locations") {
    const heads = "库位编码 货位号 库区 仓库 类型 容量 已用 状态 备注";
    const rows = s.whLocations
      .filter((l) => !site || l.site === site)
      .map((l) => {
        const used = locationUsed(s, l.id);
        return [
          "whLoc:" + l.id,
          esc(l.id),
          esc(l.code),
          esc(l.zone),
          esc(l.site),
          tag(l.type, "purple"),
          l.capacity ? fmt(l.capacity) : "不限",
          l.capacity > 0 && used > l.capacity
            ? tag(fmt(used) + " 超容", "red")
            : fmt(used),
          tag(l.active ? "启用" : "停用", l.active ? "green" : "orange"),
          esc(l.note || "—"),
        ];
      });
    return { heads, rows };
  }

  if (whTab === "picks") {
    const heads = "领料单号 仓库 领料说明 关联计划 待拣/总项 状态 下发人 下发时间";
    const rows = (s.whPickTasks || [])
      .filter((t) => !site || t.site === site)
      .map((t) => {
        const leftCount = (t.items || []).filter((l) => !l.done).length;
        const totalCount = (t.items || []).length;
        return [
          "whPick:" + t.id,
          esc(t.id),
          esc(t.site),
          (t.category === "packaging" ? tag("包装", "green") + " " : "") + esc(t.title),
          esc(
            Array.isArray(t.planIds) && t.planIds.length > 1
              ? `${t.planIds[0]} 等 ${t.planIds.length} 张`
              : t.planId || "—",
          ),
          `${leftCount} / ${totalCount}`,
          tag(
            t.status,
            t.status === "已完成"
              ? "green"
              : t.status === "已取消"
                ? "purple"
                : "orange",
          ),
          esc(t.createdBy),
          new Date(t.createdAt).toLocaleString("zh-CN", {
            timeZone: "Asia/Shanghai",
          }),
        ];
      });
    return { heads, rows };
  }

  if (whTab === "docs") {
    const issues = new Map();
    for (const r of issueBalances(s))
      issues.set(r.doc.id, (issues.get(r.doc.id) || 0) + r.remaining);
    const heads = "单号 方向 业务类型 仓库 物料编码 库位 目标库位 数量 关联单据 操作人 时间";
    const rows = s.whDocs
      .filter((doc) => !site || doc.site === site)
      .map((doc) => [
        issues.has(doc.id) || doc.sourceDocId ? "whReturnDoc:" + (doc.sourceDocId || doc.id) : "",
        esc(doc.id),
        tag(
          doc.direction,
          doc.direction === "出库"
            ? "orange"
            : doc.direction === "入库"
              ? "green"
              : "purple",
        ),
        esc(doc.bizType) + (issues.get(doc.id) > 0
          ? " " + tag("可退 " + fmt(issues.get(doc.id)), "orange")
          : issues.has(doc.id) ? " " + tag("已结清", "green") : ""),
        esc(doc.site),
        esc(doc.sku),
        esc([...new Set((doc.lots || [doc]).map((r) =>
          locMap.get(r.locId)?.code || r.locId || "未上架"))].join("、")),
        esc(doc.toLocId ? locMap.get(doc.toLocId)?.code || doc.toLocId : "—"),
        fmt(doc.qty),
        esc(doc.sourceDocId ? [doc.planId, doc.sourceDocId, doc.note].filter(Boolean).join(" · ")
          : doc.batchId || [doc.planId, doc.ref].filter(Boolean).join(" · ") || "—"),
        esc(doc.operator),
        new Date(doc.time).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }),
      ]);
    return { heads, rows };
  }

  // Default tab: bin stocks
  const heads = "库位编码 货位号 库区 仓库 物料编码 物料名称 批次号 库位数量 所属台账";
  const rows = s.whStocks
    .filter((w) => (!site || w.site === site) && w.qty > 0)
    .map((w) => {
      const loc = locMap.get(w.locId);
      const it = itemMap.get(key(w.site, w.sku));
      return [
        "whBin:" + [w.site, w.locId, w.sku].map(encodeURIComponent).join("|"),
        esc(w.locId),
        esc(loc?.code || w.locId),
        esc(loc?.zone || "—"),
        esc(w.site),
        esc(w.sku),
        esc(it?.name || "—"),
        esc(w.batchNo || "—"),
        tag(fmt(w.qty), "green"),
        it ? fmt(it.stock) : "—",
      ];
    });
  return { heads, rows };
}

export function openWarehouseModal(t, id, ctx) {
  const {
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
  } = ctx;
  ensureWarehouseCollections(s);
  const sites = [...new Set(s.items.map((i) => i.site))];
  const itemOptions = (filterSite) =>
    s.items
      .filter((i) => !filterSite || i.site === filterSite)
      .map((i) =>
        opt(
          `${i.site}|||${i.sku}`,
          `${i.site} · ${i.sku} · ${i.name}（台账 ${fmt(i.stock)}）`,
        ),
      )
      .join("");
  const locOptions = (filterSite, selected = "") =>
    s.whLocations
      .filter((l) => l.active && (!filterSite || l.site === filterSite))
      .map((l) =>
        opt(
          l.id,
          `${l.site} · ${l.code}（${l.zone} / ${l.type}）`,
          selected,
        ),
      )
      .join("");

  const segRadio = (name, items, checkedVal, extra = "") =>
    `<div class="seg-control tone-segmented full" role="radiogroup" ${extra}>` +
    items
      .map(
        ([v, label]) =>
          `<label><input type="radio" name="${name}" value="${esc(v)}"${String(v) === String(checkedVal) ? " checked" : ""}>${esc(label)}</label>`,
      )
      .join("") +
    "</div>";
  const qtyGroup = (label, name, val, min = 1, unit = "件", step = 1) =>
    `<label class="tone-field">${label}<div class="tone-input-group">` +
    `<input class="tone-input" required name="${name}" type="number" value="${esc(val)}" min="${min}" step="${step}">` +
    `<span class="tone-input-group-addon">${esc(unit)}</span>` +
    "</div></label>";
  const attachSelectFilter = (sel, placeholder = "输入关键词筛选…") => {
    if (!sel || sel.options.length <= 8) return;
    const label = sel.closest("label");
    if (!label) return;
    const wrap = sel.ownerDocument.createElement("div");
    wrap.className = "field-filter-wrap";
    const filter = sel.ownerDocument.createElement("input");
    filter.type = "search";
    filter.className = "tone-input";
    filter.placeholder = placeholder;
    filter.autocomplete = "off";
    filter.setAttribute("aria-label", placeholder);
    let snapshot = [...sel.options].map((o) => o.cloneNode(true));
    const rebuild = () => {
      const terms = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const cur = sel.value;
      const matches = snapshot.filter((o) =>
        terms.every((term) => o.textContent.toLowerCase().includes(term)),
      );
      sel.replaceChildren(...matches.map((o) => o.cloneNode(true)));
      if (matches.some((o) => o.value === cur)) sel.value = cur;
      sel.dispatchEvent(new Event("change"));
    };
    filter.oninput = rebuild;
    sel.parentNode.insertBefore(wrap, sel);
    wrap.append(filter, sel);
    return () => {
      snapshot = [...sel.options].map((o) => o.cloneNode(true));
      filter.value = "";
    };
  };

  switch (t) {
    case "whLocation": {
      const editing = id ? s.whLocations.find((l) => l.id === id) : null;
      if (!sites.length && !editing)
        return show("请先在库存管理建档", notice("需先在「库存管理」建立仓库及物料档案，再维护库位。") + btn("打开库存管理", "go:5"));
      const existingZones = [...new Set(s.whLocations.map((l) => l.zone).filter(Boolean))];
      show(
        editing ? `编辑库位 · ${esc(editing.code)}` : "新增库位",
        `<datalist id="whZonesList">${existingZones.map((z) => `<option value="${esc(z)}"></option>`).join("")}</datalist>` +
          (editing
            ? notice(`仓库：${esc(editing.site)} · 库位编码：${esc(editing.id)} · 货位号：${esc(editing.code)}`)
            : `<label class="tone-field">所属仓库<select class="tone-input" name="site">${sites
                .map((v) => opt(v, v, site || sites[0]))
                .join("")}</select></label>` +
              '<div class="pair">' +
              field("货位号（如 A-01-03）", "code", "text", "") +
              optField("条码编号（留空自动生成）", "id", "text", "", 'placeholder="如 LOC-1A03"') +
              "</div>") +
          '<div class="pair">' +
          field("库区（如 A区 · 成品区）", "zone", "text", editing?.zone || "A区 · 成品区", 'list="whZonesList"') +
          `<label class="tone-field">库位类型<select class="tone-input" name="locType">${locationTypes
            .map((v) => opt(v, v, editing?.type || locationTypes[0]))
            .join("")}</select></label>` +
          "</div>" +
          '<div class="pair">' +
          qtyGroup("容量上限（0 为不限）", "capacity", editing?.capacity ?? 0, 0, "件") +
          (editing
            ? `<div class="tone-field"><span class="tone-label">状态</span>${segRadio("active", [["1", "启用"], ["0", "停用"]], editing.active ? "1" : "0")}</div>`
            : optField("备注", "note", "text", "")) +
          "</div>" +
          (editing ? optField("备注", "note", "text", editing.note || "") : ""),
        (a) =>
          sync({
            type: "whLocation",
            op: editing ? "update" : "add",
            ...(editing ? { id: editing.id, active: a.active !== "0" } : { site: a.site, code: a.code, id: a.id }),
            zone: a.zone,
            locType: a.locType,
            capacity: +a.capacity,
            note: a.note,
          }),
        editing ? "保存库位" : "新增库位",
      );
      return true;
    }

    case "whLoc": {
      const loc = s.whLocations.find((l) => l.id === id);
      if (!loc) return true;
      const used = locationUsed(s, loc.id);
      const bins = s.whStocks.filter((w) => w.locId === loc.id && w.qty > 0);
      show(
        `库位详情 · ${esc(loc.code)}`,
        notice(
          `<div class="between"><span>条码编号</span><b>${esc(loc.id)}</b></div>` +
            `<div class="between"><span>所属仓库</span><b>${esc(loc.site)}</b></div>` +
            `<div class="between"><span>库区 / 类型</span><b>${esc(loc.zone)} · ${esc(loc.type)}</b></div>` +
            `<div class="between"><span>当前库存 / 容量</span><b>${fmt(used)} / ${loc.capacity ? fmt(loc.capacity) : "不限"}</b></div>` +
            `<div class="between"><span>状态</span><b>${loc.active ? "启用" : "停用"}</b></div>`,
        ) +
          barcodeSvg(loc.id, `${esc(loc.site)} · ${esc(loc.code)}`) +
          (bins.length
            ? '<div class="scroll"><table><thead><tr><th>物料编码</th><th>批次</th><th>数量</th></tr></thead><tbody>' +
              bins
                .map(
                  (b) =>
                    `<tr tabindex="0" data-a="whBin:${[b.site, b.locId, b.sku].map(encodeURIComponent).join("|")}"><td>${esc(b.sku)}</td><td>${esc(b.batchNo || "—")}</td><td>${fmt(b.qty)}</td></tr>`,
                )
                .join("") +
              "</tbody></table></div>"
            : notice("当前库位暂无物料库存")) +
          '<div class="row">' +
          btn("打印标签", `whLabel:loc|${loc.id}`, "") +
          actButton(allow, btn, "whInbound", `loc:${loc.id}`, "primary", "入库到此库位") +
          actButton(allow, btn, "whLocation", loc.id, "", "编辑库位") +
          (allow("whLocation") && used === 0
            ? btn("删除库位", `whRemoveLoc:${loc.id}`, "")
            : "") +
          "</div>",
      );
      return true;
    }

    case "whRemoveLoc": {
      const loc = s.whLocations.find((l) => l.id === id);
      if (!loc) return true;
      show(
        "删除库位",
        notice(`确认删除库位 ${esc(loc.site)} · ${esc(loc.code)}（${esc(loc.id)}）？`),
        () => sync({ type: "whLocation", op: "remove", id: loc.id }),
        "确认删除",
      );
      return true;
    }

    case "whBin": {
      const [bSite, locId, sku] = String(id || "").split("|").map(decodeURIComponent);
      const loc = s.whLocations.find((l) => l.id === locId);
      const it = s.items.find((i) => i.site === bSite && i.sku === sku);
      const rows = s.whStocks.filter(
        (w) => w.site === bSite && w.locId === locId && w.sku === sku && w.qty > 0,
      );
      const total = rows.reduce((n, w) => n + w.qty, 0);
      show(
        `库位物料 · ${esc(loc?.code || locId)} · ${esc(sku)}`,
        notice(
          `<div class="between"><span>仓库</span><b>${esc(bSite)}</b></div>` +
            `<div class="between"><span>库位</span><b>${esc(loc?.code || locId)}（${esc(loc?.zone || "")}）</b></div>` +
            `<div class="between"><span>物料</span><b>${esc(sku)} · ${esc(it?.name || "")}</b></div>` +
            `<div class="between"><span>库位数量</span><b>${fmt(total)}</b></div>` +
            `<div class="between"><span>库存总台账</span><b>${it ? fmt(it.stock) : "—"}</b></div>`,
        ) +
          barcodeSvg(sku, `${esc(it?.name || "")} · ${esc(loc?.code || locId)}`) +
          '<div class="row">' +
          actButton(allow, btn, "whOutbound", `bin:${encodeURIComponent(locId)}|${encodeURIComponent(sku)}`, "primary", "登记出库") +
          actButton(allow, btn, "whMove", `bin:${encodeURIComponent(locId)}|${encodeURIComponent(sku)}`, "", "库位移动") +
          btn("打印物料标签", `whLabel:sku|${sku}`, "") +
          "</div>",
      );
      return true;
    }

    case "whInbound": {
      let presetLoc = "";
      let presetSku = "";
      if (id?.startsWith("loc:")) presetLoc = id.slice(4);
      if (id?.startsWith("scan:")) {
        const [l, k] = id.slice(5).split("|").map(decodeURIComponent);
        presetLoc = l || "";
        presetSku = k || "";
      }
      const activeLocs = s.whLocations.filter((l) => l.active && (!site || l.site === site));
      if (!activeLocs.length)
        return show("暂无可用库位", notice("请先新增至少一个启用的库位。") + actButton(allow, btn, "whLocation", "", "primary", "新增库位"));
      const codes = packagingCodes(s.packMaterials);
      const preferredSite = codes.get(presetSku.toUpperCase());
      const selLoc = activeLocs.find(l => l.id === presetLoc)
        || activeLocs.find(l => l.site === preferredSite)
        || activeLocs[0];
      if (presetSku) {
        const scanned = s.items.find(i => i.site === selLoc.site && i.sku.toUpperCase() === presetSku.toUpperCase());
        if (!scanned) return show("请核对入库仓库", notice(
          esc(presetSku) + " 在 " + esc(selLoc.site) + " 未建档。" +
          (preferredSite ? "推荐入库仓库：" + esc(preferredSite) : "请检查仓库和物料编码。")));
        presetSku = scanned.sku;
      }
      const siteItems = s.items.filter((i) => i.site === selLoc.site);
      if (!siteItems.length)
        return show("仓库暂无物料", notice(`仓库 ${esc(selLoc.site)} 暂无物料档案，请先在「库存管理」建档。`));

      show(
        "入库上架",
        notice("「台账分配上架」将现有未上架台账分配到库位（不重复增加总台账）；「采购/完工/退货入库」将同步增加库存管理台账。") +
          `<label class="tone-field">入库类型<select class="tone-input" name="bizType">${inboundTypes
            .map((v) => opt(v, v))
            .join("")}</select></label>` +
          `<label class="tone-field">目标库位<select class="tone-input" name="locId" id="whInLoc">${locOptions(site, selLoc.id)}</select></label>` +
          `<label class="tone-field">物料编码<select class="tone-input" name="sku" id="whInSku">${siteItems
            .map((i) => {
              const unbinned = Math.max(0, i.stock - binStockTotal(s, i.site, i.sku));
              return opt(
                i.sku,
                `${i.sku} · ${i.name}（台账 ${fmt(i.stock)} / 未上架 ${fmt(unbinned)}）`,
                presetSku || siteItems[0].sku,
              );
            })
            .join("")}</select></label>` +
          '<small id="whInRecommended" aria-live="polite"></small>' +
          '<div class="pair">' +
          qtyGroup("入库数量", "qty", 1, 1, "件") +
          optField("批次号（可选）", "batchNo", "text", "", 'placeholder="如 LOT-261223"') +
          "</div>" +
          field("依据单号 / 备注", "ref", "text", "上架单"),
        (a) =>
          sync({
            type: "whInbound",
            bizType: a.bizType,
            locId: a.locId,
            sku: a.sku,
            qty: +a.qty,
            batchNo: a.batchNo,
            ref: a.ref,
          }),
        "确认入库",
      );
      const locSel = modal.querySelector("#whInLoc");
      const skuSel = modal.querySelector("#whInSku");
      attachSelectFilter(locSel, "筛选库位…");
      const refreshInSkuFilter = attachSelectFilter(skuSel, "输入物料编码或名称筛选…");
      if (locSel && skuSel) {
        const recommend = () => {
          const preferred = codes.get(skuSel.value.toUpperCase());
          const hint = modal.querySelector("#whInRecommended");
          hint.hidden = !preferred;
          hint.textContent = preferred ? "包材推荐仓库：" + preferred : "";
        };
        skuSel.addEventListener("change", recommend);
        recommend();
        locSel.onchange = () => {
          const chosen = s.whLocations.find((l) => l.id === locSel.value);
          if (!chosen) return;
          const previous = skuSel.value;
          skuSel.innerHTML = s.items
            .filter((i) => i.site === chosen.site)
            .map((i) => {
              const unbinned = Math.max(0, i.stock - binStockTotal(s, i.site, i.sku));
              return opt(
                i.sku,
                `${i.sku} · ${i.name}（台账 ${fmt(i.stock)} / 未上架 ${fmt(unbinned)}）`,
              );
            })
            .join("");
          if ([...skuSel.options].some(o => o.value === previous)) skuSel.value = previous;
          recommend();
          refreshInSkuFilter?.();
        };
      }
      return true;
    }

    case "whOutbound": {
      let presetLoc = "";
      let presetSku = "";
      if (id?.startsWith("bin:") || id?.startsWith("scan:")) {
        const raw = id.slice(id.indexOf(":") + 1);
        const [l, k] = raw.split("|").map(decodeURIComponent);
        presetLoc = l || "";
        presetSku = k || "";
      }
      const stockLocs = s.whLocations.filter(
        (l) =>
          (!site || l.site === site) &&
          s.whStocks.some((w) => w.locId === l.id && w.qty > 0),
      );
      if (!stockLocs.length)
        return show("库位暂无可出库库存", notice("请先通过「入库上架」将物料放入库位。") + actButton(allow, btn, "whInbound", "", "primary", "入库上架"));
      const selLoc = stockLocs.find((l) => l.id === presetLoc) || stockLocs[0];
      const binItems = (locId) => {
        const grouped = new Map();
        for (const w of s.whStocks) {
          if (w.locId !== locId || w.qty <= 0) continue;
          grouped.set(w.sku, (grouped.get(w.sku) || 0) + w.qty);
        }
        return [...grouped.entries()];
      };
      const initialItems = binItems(selLoc.id);
      const selSku = presetSku && initialItems.some(([k]) => k === presetSku) ? presetSku : initialItems[0][0];
      const openBatches = (bSite, bSku) =>
        d.batches.filter(
          (b) => b.site === bSite && b.sku === bSku && b.ready > 0 && b.sent < b.qty,
        );

      show(
        "出库拣货",
        notice("出库将同步扣减对应仓库的「库存管理」台账；选择「交付拣货」并关联交付批次时，将同步登记批次发货数量。") +
          `<label class="tone-field">出库类型<select class="tone-input" name="bizType" id="whOutType">${outboundTypes
            .map((v) => opt(v, v))
            .join("")}</select></label>` +
          `<label class="tone-field">拣货库位<select class="tone-input" name="locId" id="whOutLoc">${stockLocs
            .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`, selLoc.id))
            .join("")}</select></label>` +
          `<label class="tone-field">物料编码<select class="tone-input" name="sku" id="whOutSku">${initialItems
            .map(([k, q]) => {
              const it = s.items.find((i) => i.site === selLoc.site && i.sku === k);
              return opt(k, `${k} · ${it?.name || ""}（库位可用 ${fmt(q)}）`, selSku);
            })
            .join("")}</select></label>` +
          `<label class="tone-field" id="whOutBatchWrap">关联交付批次（可选，联动发货）<select class="tone-input" name="batchId" id="whOutBatch">${opt("", "不关联交付批次（仅扣减台账）")}${openBatches(selLoc.site, selSku)
            .map((b) => opt(b.id, `${b.id} · ${b.dest} · 可发 ${fmt(b.ready)}`))
            .join("")}</select></label>` +
          '<label class="tone-field" id="whOutPlanWrap" style="display:none">关联生产计划（可选，抵扣计划用料）<select class="tone-input" name="planId"></select></label>' +
          qtyGroup("出库数量", "qty", 1, 1, "件") +
          field("拣货/出库单号", "ref", "text", "拣货出库"),
        (a) =>
          sync({
            type: "whOutbound",
            bizType: a.bizType,
            locId: a.locId,
            sku: a.sku,
            batchId: a.bizType === "交付拣货" ? a.batchId : "",
            planId: a.bizType === "生产领料" ? a.planId : "",
            qty: +a.qty,
            ref: a.ref,
          }),
        "确认出库",
      );
      const typeSel = modal.querySelector("#whOutType");
      const locSel = modal.querySelector("#whOutLoc");
      const skuSel = modal.querySelector("#whOutSku");
      const batchSel = modal.querySelector("#whOutBatch");
      const batchWrap = modal.querySelector("#whOutBatchWrap");
      attachSelectFilter(locSel, "筛选库位…");
      const refreshOutSkuFilter = attachSelectFilter(skuSel, "输入物料编码或名称筛选…");
      const refreshBatches = () => {
        const chosen = s.whLocations.find((l) => l.id === locSel.value);
        if (!chosen || !batchSel) return;
        const planWrap = modal.querySelector("#whOutPlanWrap");
        planWrap.style.display = typeSel.value === "生产领料" ? "" : "none";
        planWrap.querySelector("select").innerHTML =
          opt("", "不关联计划（可从出入库流水退料）") +
          d.plans.filter((p) => p.site === chosen.site && p.left > 0 &&
            p.parts.some((m) => m.sku === skuSel.value))
            .map((p) => opt(p.id, p.id + " · " + p.productName)).join("");
        const list = openBatches(chosen.site, skuSel.value);
        batchSel.innerHTML =
          opt("", "不关联交付批次（仅扣减台账）") +
          list
            .map((b) => opt(b.id, `${b.id} · ${b.dest} · 可发 ${fmt(b.ready)}`))
            .join("");
        if (batchWrap)
          batchWrap.style.display = typeSel.value === "交付拣货" ? "" : "none";
      };
      if (typeSel) typeSel.onchange = refreshBatches;
      if (locSel && skuSel) {
        locSel.onchange = () => {
          const chosen = s.whLocations.find((l) => l.id === locSel.value);
          if (!chosen) return;
          skuSel.innerHTML = binItems(chosen.id)
            .map(([k, q]) => {
              const it = s.items.find((i) => i.site === chosen.site && i.sku === k);
              return opt(k, `${k} · ${it?.name || ""}（库位可用 ${fmt(q)}）`);
            })
            .join("");
          refreshOutSkuFilter?.();
          refreshBatches();
        };
        skuSel.onchange = refreshBatches;
      }
      return true;
    }

    case "whMove": {
      let presetLoc = "";
      let presetSku = "";
      if (id?.startsWith("bin:") || id?.startsWith("scan:")) {
        const raw = id.slice(id.indexOf(":") + 1);
        const [l, k] = raw.split("|").map(decodeURIComponent);
        presetLoc = l || "";
        presetSku = k || "";
      }
      const stockLocs = s.whLocations.filter(
        (l) =>
          (!site || l.site === site) &&
          s.whStocks.some((w) => w.locId === l.id && w.qty > 0),
      );
      if (!stockLocs.length)
        return show("库位暂无可移动库存", notice("请先通过「入库上架」将物料放入库位。"));
      const selLoc = stockLocs.find((l) => l.id === presetLoc) || stockLocs[0];
      const targetLocs = (fromLoc) =>
        s.whLocations.filter(
          (l) => l.active && l.site === fromLoc.site && l.id !== fromLoc.id,
        );
      const tList = targetLocs(selLoc);
      if (!tList.length)
        return show("暂无可移入的目标库位", notice(`仓库 ${esc(selLoc.site)} 需要至少两个启用库位才能执行移库。`));
      const binItems = (locId) => {
        const grouped = new Map();
        for (const w of s.whStocks) {
          if (w.locId !== locId || w.qty <= 0) continue;
          grouped.set(w.sku, (grouped.get(w.sku) || 0) + w.qty);
        }
        return [...grouped.entries()];
      };
      const initialItems = binItems(selLoc.id);
      const selSku = presetSku && initialItems.some(([k]) => k === presetSku) ? presetSku : initialItems[0][0];

      show(
        "库位移动",
        `<label class="tone-field">源库位<select class="tone-input" name="locId" id="whMovFrom">${stockLocs
          .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`, selLoc.id))
          .join("")}</select></label>` +
          `<label class="tone-field">物料编码<select class="tone-input" name="sku" id="whMovSku">${initialItems
            .map(([k, q]) => opt(k, `${k}（可用 ${fmt(q)}）`, selSku))
            .join("")}</select></label>` +
          `<label class="tone-field">目标库位<select class="tone-input" name="toLocId" id="whMovTo">${tList
            .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`))
            .join("")}</select></label>` +
          qtyGroup("移动数量", "qty", 1, 1, "件") +
          field("移库说明", "ref", "text", "库位整理移库"),
        (a) =>
          sync({
            type: "whMove",
            locId: a.locId,
            toLocId: a.toLocId,
            sku: a.sku,
            qty: +a.qty,
            ref: a.ref,
          }),
        "确认移库",
      );
      const fromSel = modal.querySelector("#whMovFrom");
      const skuSel = modal.querySelector("#whMovSku");
      const toSel = modal.querySelector("#whMovTo");
      attachSelectFilter(fromSel, "筛选源库位…");
      const refreshMovSkuFilter = attachSelectFilter(skuSel, "筛选物料编码…");
      const refreshMovToFilter = attachSelectFilter(toSel, "筛选目标库位…");
      if (fromSel && skuSel && toSel) {
        fromSel.onchange = () => {
          const chosen = s.whLocations.find((l) => l.id === fromSel.value);
          if (!chosen) return;
          skuSel.innerHTML = binItems(chosen.id)
            .map(([k, q]) => opt(k, `${k}（可用 ${fmt(q)}）`))
            .join("");
          toSel.innerHTML = targetLocs(chosen)
            .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`))
            .join("");
          refreshMovSkuFilter?.();
          refreshMovToFilter?.();
        };
      }
      return true;
    }

    case "whLabel": {
      const [kind, target] = String(id || "").split("|");
      let cards = "";
      if (kind === "loc") {
        const loc = s.whLocations.find((l) => l.id === target);
        if (loc)
          cards = `<div class="whLabelCard"><b>${esc(loc.code)}</b><small>${esc(loc.site)} · ${esc(loc.zone)} · ${esc(loc.type)}</small>${barcodeSvg(loc.id)}</div>`;
      } else if (kind === "sku") {
        const it = s.items.find((i) => i.sku === target);
        cards = `<div class="whLabelCard"><b>${esc(target)}</b><small>${esc(it?.name || "")}</small>${barcodeSvg(target)}</div>`;
      } else {
        const locs = s.whLocations.filter((l) => l.active && (!site || l.site === site));
        cards = locs
          .map(
            (loc) =>
              `<div class="whLabelCard"><b>${esc(loc.code)}</b><small>${esc(loc.site)} · ${esc(loc.zone)} · ${esc(loc.type)}</small>${barcodeSvg(loc.id)}</div>`,
          )
          .join("");
      }
      show(
        "条码标签打印",
        notice("支持直接连接热敏标签机或 A4 打印。") +
          `<div class="whLabelGrid">${cards || notice("暂无可打印标签")}</div>` +
          '<div class="row"><button type="button" class="tone-btn primary" data-variant="primary" id="whPrintBtn">打印标签</button></div>',
      );
      const printBtn = modal.querySelector("#whPrintBtn");
      if (printBtn) printBtn.onclick = () => window.print();
      return true;
    }

    case "whScan": {
      show(
        "扫码快速作业",
        notice("支持安卓扫码手机侧键直扫（不弹软键盘）、实时摄像头扫码、拍照扫码或手动输入。可「先扫库位，再扫物料」连续定位。") +
          '<div class="stack">' +
          '<input class="tone-input" id="whScanInput" type="search" inputmode="none" placeholder="按扫码键扫入库位码或物料编码" autocomplete="off">' +
          '<div class="row">' +
          '<button type="button" class="tone-btn" data-variant="secondary" id="whKbdBtn">手动键盘</button>' +
          '<button type="button" class="tone-btn" data-variant="secondary" id="whCamBtn">摄像头扫码</button>' +
          '<label class="tone-btn" data-variant="secondary" for="whPhotoInput">拍照扫码</label>' +
          '<input type="file" id="whPhotoInput" accept="image/*" capture="environment" hidden>' +
          "</div>" +
          "</div>" +
          '<div id="whScanMsg" class="notice warn tone-alert" data-tone="warning" role="status" hidden></div>' +
          '<div id="whCamWrap" class="whCamWrap" hidden><video id="whCamVideo" playsinline autoplay muted></video><button type="button" class="tone-btn" data-variant="secondary" id="whCamStop">关闭摄像头</button></div>' +
          '<div id="whScanResult" class="stack"></div>',
      );

      let reader = null;
      let scannedLoc = null;
      const msgEl = modal.querySelector("#whScanMsg");
      const showMsg = (text) => {
        if (!msgEl) return;
        msgEl.textContent = text;
        msgEl.hidden = !text;
      };
      const stopCam = () => {
        if (reader) {
          try {
            reader.reset();
          } catch {}
          reader = null;
        }
        const wrap = modal.querySelector("#whCamWrap");
        if (wrap) wrap.hidden = true;
      };

      const input = modal.querySelector("#whScanInput");
      const kbdBtn = modal.querySelector("#whKbdBtn");
      const resultEl = modal.querySelector("#whScanResult");
      const onModalKey = (e) => {
        if (!input || !input.isConnected || document.activeElement === input)
          return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key.length === 1) {
          input.focus();
          input.value = e.key;
          e.preventDefault();
          renderMatch(input.value);
        }
      };
      const cleanup = () => {
        stopCam();
        modal.removeEventListener("keydown", onModalKey);
      };
      modal._viewCleanup = cleanup;
      modal.addEventListener("keydown", onModalKey);
      modal.addEventListener("close", cleanup, { once: true });

      if (kbdBtn && input) {
        kbdBtn.onclick = () => {
          const isNone = input.getAttribute("inputmode") === "none";
          input.setAttribute("inputmode", isNone ? "text" : "none");
          kbdBtn.textContent = isNone ? "PDA防弹键盘" : "手动键盘";
          input.focus();
        };
      }

      const renderMatch = (raw) => {
        const code = String(raw || "").trim();
        if (!code) {
          resultEl.innerHTML = "";
          return;
        }
        const loc = findLocationByScan(s, code);
        if (loc) {
          scannedLoc = loc;
          const bins = s.whStocks.filter((w) => w.locId === loc.id && w.qty > 0);
          resultEl.innerHTML =
            notice(
              `<div class="between"><span>已锁定库位（可继续扫物料码）</span><b>${esc(loc.site)} · ${esc(loc.code)}</b></div>` +
                `<div class="between"><span>库区 / 类型</span><b>${esc(loc.zone)} · ${esc(loc.type)}</b></div>` +
                `<div class="between"><span>当前物料种类</span><b>${bins.length} 种</b></div>`,
            ) +
            (bins.length
              ? bins
                  .map(
                    (b) =>
                      `<div class="tone-card box whScanCard"><div class="between"><b>${esc(b.sku)}</b>${tag(fmt(b.qty), "green")}</div><div class="row">` +
                      actButton(allow, btn, "whOutbound", `scan:${encodeURIComponent(loc.id)}|${encodeURIComponent(b.sku)}`, "primary", "扫码出库") +
                      actButton(allow, btn, "whMove", `scan:${encodeURIComponent(loc.id)}|${encodeURIComponent(b.sku)}`, "", "移库") +
                      "</div></div>",
                  )
                  .join("")
              : "") +
            actButton(allow, btn, "whInbound", `scan:${encodeURIComponent(loc.id)}|`, "", "入库上架到此库位");
          return;
        }
        const matchedItems = s.items.filter(
          (i) => i.sku.toUpperCase() === code.toUpperCase(),
        );
        if (matchedItems.length) {
          const sku = matchedItems[0].sku;
          if (scannedLoc) {
            const locBinQty = s.whStocks
              .filter((w) => w.locId === scannedLoc.id && w.sku === sku && w.qty > 0)
              .reduce((n, w) => n + w.qty, 0);
            resultEl.innerHTML =
              notice(
                `<div class="between"><span>已组合定位</span><b>${esc(scannedLoc.code)} · ${esc(sku)}</b></div>` +
                  `<div class="between"><span>物料名称</span><b>${esc(matchedItems[0].name)}</b></div>` +
                  `<div class="between"><span>该库位可用数量</span><b>${fmt(locBinQty)}</b></div>`,
              ) +
              '<div class="row">' +
              (locBinQty > 0
                ? actButton(allow, btn, "whOutbound", `scan:${encodeURIComponent(scannedLoc.id)}|${encodeURIComponent(sku)}`, "primary", "扫码出库") +
                  actButton(allow, btn, "whMove", `scan:${encodeURIComponent(scannedLoc.id)}|${encodeURIComponent(sku)}`, "", "移库")
                : "") +
              actButton(allow, btn, "whInbound", `scan:${encodeURIComponent(scannedLoc.id)}|${encodeURIComponent(sku)}`, locBinQty > 0 ? "" : "primary", "入库到此库位") +
              '<button type="button" class="tone-btn" data-variant="ghost" id="whUnlockLoc">清除锁定库位</button>' +
              "</div>";
            const unlock = modal.querySelector("#whUnlockLoc");
            if (unlock) {
              unlock.onclick = () => {
                scannedLoc = null;
                renderMatch(sku);
                input?.focus();
              };
            }
            return;
          }
          const bins = s.whStocks.filter(
            (w) => w.sku.toUpperCase() === code.toUpperCase() && w.qty > 0,
          );
          const locMap = new Map(s.whLocations.map((l) => [l.id, l]));
          resultEl.innerHTML =
            notice(
              `<div class="between"><span>识别到物料</span><b>${esc(sku)} · ${esc(matchedItems[0].name)}</b></div>` +
                `<div class="between"><span>分布库位</span><b>${bins.length} 个</b></div>`,
            ) +
            (bins.length
              ? bins
                  .map((b) => {
                    const l = locMap.get(b.locId);
                    return (
                      `<div class="tone-card box whScanCard"><div class="between"><b>${esc(b.site)} · ${esc(l?.code || b.locId)}</b>${tag(fmt(b.qty), "green")}</div><div class="row">` +
                      actButton(allow, btn, "whOutbound", `scan:${encodeURIComponent(b.locId)}|${encodeURIComponent(b.sku)}`, "primary", "扫码出库") +
                      actButton(allow, btn, "whMove", `scan:${encodeURIComponent(b.locId)}|${encodeURIComponent(b.sku)}`, "", "移库") +
                      "</div></div>"
                    );
                  })
                  .join("")
              : notice("该物料暂未上架到任何库位")) +
            actButton(allow, btn, "whInbound", `scan:|${encodeURIComponent(sku)}`, "", "入库上架");
          return;
        }
        resultEl.innerHTML = notice(`未匹配到库位或物料「${esc(code)}」，请核对编码。`);
      };

      if (input) {
        input.oninput = () => renderMatch(input.value);
        input.onkeydown = (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            renderMatch(input.value);
            input.select();
          }
        };
        setTimeout(() => input.focus(), 30);
      }

      const camBtn = modal.querySelector("#whCamBtn");
      const stopBtn = modal.querySelector("#whCamStop");
      const photoInput = modal.querySelector("#whPhotoInput");
      if (stopBtn) stopBtn.onclick = stopCam;

      if (camBtn) {
        camBtn.onclick = async () => {
          showMsg("");
          if (!navigator.mediaDevices?.getUserMedia) {
            showMsg(
              window.isSecureContext
                ? "当前浏览器不支持实时摄像头接口，请点击「拍照扫码」或使用扫码枪/手动输入。"
                : "实时摄像头需要 HTTPS 或 localhost 安全连接；当前非安全连接，请点击「拍照扫码」直接调用手机相机识别。",
            );
            return;
          }
          try {
            stopCam();
            const wrap = modal.querySelector("#whCamWrap");
            const video = modal.querySelector("#whCamVideo");
            wrap.hidden = false;
            reader = new BrowserMultiFormatReader();
            await reader.decodeFromConstraints(
              {
                audio: false,
                video: { facingMode: { ideal: "environment" } },
              },
              video,
              (result) => {
                if (result?.getText?.()) {
                  input.value = result.getText();
                  renderMatch(input.value);
                  stopCam();
                  showMsg("");
                }
              },
            );
          } catch (err) {
            stopCam();
            const name = err?.name || "";
            if (name === "NotAllowedError" || name === "PermissionDeniedError") {
              showMsg("摄像头权限被拒绝，请在浏览器地址栏允许相机权限，或使用「拍照扫码」。");
            } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
              showMsg("未检测到可用摄像头，请使用扫码枪或手动输入。");
            } else {
              showMsg("无法开启实时摄像头（" + (err?.message || "请检查权限或使用 HTTPS") + "），可改用「拍照扫码」。");
            }
          }
        };
      }

      if (photoInput) {
        photoInput.onchange = async () => {
          const file = photoInput.files?.[0];
          if (!file) return;
          showMsg("正在识别照片中的条码/二维码…");
          const url = URL.createObjectURL(file);
          try {
            const imgReader = new BrowserMultiFormatReader();
            const result = await imgReader.decodeFromImageUrl(url);
            const text = result?.getText?.();
            if (text) {
              input.value = text;
              renderMatch(text);
              showMsg("");
            } else {
              showMsg("未在照片中识别到条码或二维码，请对焦清晰后重试。");
            }
          } catch {
            showMsg("未识别到有效条码或二维码，请让条码居中清晰后重新拍照。");
          } finally {
            URL.revokeObjectURL(url);
            photoInput.value = "";
          }
        };
      }
      return true;
    }

    case "whPickCreate": {
      const presetPlanId = id?.startsWith("plan:") ? id.slice(5) : "";
      const openPlans = (d.plans || []).filter((p) => p.left > 0 && p.parts?.length);
      if (!sites.length)
        return show("请先在库存管理建档", notice("需先在「库存管理」建立仓库及物料档案。"));
      const initialSite = site || sites[0];
      const defaultMode = openPlans.length && presetPlanId ? "plan" : "manual";
      const pickItemOpts = (siteName, selectedSku = "") => {
        const list = s.items.filter((i) => i.site === siteName);
        return (
          '<option value="">选择物料</option>' +
          list
            .map((i) =>
              opt(
                i.sku,
                `${i.sku} · ${i.name}（台账 ${fmt(i.stock)}）`,
                selectedSku,
              ),
            )
            .join("")
        );
      };
      show(
        "下发领料单（推送至 PDA）",
        notice("下发后，PDA 端「备料任务」列表将实时接收全部领料明细；每完成一项拣料，对应任务自动消除。") +
          (openPlans.length
            ? `<div class="tone-field"><span class="tone-label">下发方式</span>${segRadio("mode", [["plan", "按生产计划 BOM"], ["manual", "手工填写明细"]], defaultMode, 'id="whPickMode"')}</div>` +
              `<label class="tone-field" id="whPickPlanWrap">选择生产计划<select class="tone-input" name="planId" id="whPickPlan">${openPlans
                .map((p) =>
                  opt(
                    p.id,
                    `${p.id} · ${p.site} · ${p.sku}（剩余 ${fmt(p.left)} 件，${p.parts.length} 项子件）`,
                    presetPlanId || openPlans[0].id,
                  ),
                )
                .join("")}</select></label>`
            : '<input type="hidden" name="mode" value="manual">') +
          `<div id="whPickManualWrap" class="stack">` +
          `<label class="tone-field">领料仓库<select class="tone-input" name="site" id="whPickSite">${sites
            .map((v) => opt(v, v, initialSite))
            .join("")}</select></label>` +
          `<div class="row-editor" id="whPickEditor">` +
          `<div class="row-editor-head"><span class="tone-label">领料明细</span><div class="row-editor-tools">` +
          `<button type="button" class="tone-btn flat" data-variant="ghost" id="whPickPasteToggle">从表格粘贴</button>` +
          `<button type="button" class="tone-btn" data-variant="secondary" id="whPickAddRow">添加物料</button>` +
          `</div></div>` +
          `<div class="row-editor-paste" id="whPickPasteBox" hidden>` +
          `<textarea class="tone-input pack-textarea" id="whPickPasteInput" rows="3" placeholder="每行一条：物料编码,数量&#10;MD-3107,80&#10;CN-3108,60"></textarea>` +
          `<div class="row"><button type="button" class="tone-btn" data-variant="secondary" id="whPickPasteApply">解析并填入明细行</button></div>` +
          `</div>` +
          `<div class="row-editor-list" id="whPickRows"></div>` +
          `<p class="tone-field-error row-editor-err" id="whPickErr" role="alert"></p>` +
          `</div></div>` +
          optField("领料单说明 / 领料班组", "title", "text", "", 'placeholder="如：一线总装领料"'),
        (a) => {
          if (a.mode === "plan" && a.planId) {
            return sync({
              type: "whPickCreate",
              planId: a.planId,
              title: a.title,
            });
          }
          const rowEls = [...modal.querySelectorAll("#whPickRows .row-editor-line")];
          const items = [];
          const seen = new Set();
          for (const el of rowEls) {
            const sku = el.querySelector("select")?.value?.trim() || "";
            const qty = Number(el.querySelector("input[type=number]")?.value);
            if (!sku && !qty) continue;
            if (!sku) throw Error("请选择领料物料，或移除空白行");
            if (!Number.isFinite(qty) || qty <= 0)
              throw Error(`物料 ${sku} 的领料数量须大于 0`);
            if (seen.has(sku)) throw Error(`领料明细存在重复物料：${sku}`);
            seen.add(sku);
            items.push({ sku, qty });
          }
          if (!items.length) throw Error("请至少添加一条领料明细");
          return sync({
            type: "whPickCreate",
            site: a.site,
            title: a.title || "手工领料单",
            items,
          });
        },
        "下发至 PDA",
      );
      const modeRadios = [...modal.querySelectorAll('input[name="mode"]')];
      const planWrap = modal.querySelector("#whPickPlanWrap");
      const manualWrap = modal.querySelector("#whPickManualWrap");
      const siteSel = modal.querySelector("#whPickSite");
      const rowsWrap = modal.querySelector("#whPickRows");
      const errEl = modal.querySelector("#whPickErr");
      const addRowBtn = modal.querySelector("#whPickAddRow");
      const pasteToggle = modal.querySelector("#whPickPasteToggle");
      const pasteBox = modal.querySelector("#whPickPasteBox");
      const pasteInput = modal.querySelector("#whPickPasteInput");
      const pasteApply = modal.querySelector("#whPickPasteApply");

      const currentSite = () => siteSel?.value || initialSite;
      const appendPickRow = (sku = "", qty = "") => {
        if (!rowsWrap) return;
        const line = modal.ownerDocument.createElement("div");
        line.className = "row-editor-line";
        line.innerHTML =
          `<select class="tone-input" aria-label="选择领料物料">${pickItemOpts(currentSite(), sku)}</select>` +
          `<div class="tone-input-group"><input class="tone-input" type="number" min="1" step="1" placeholder="数量" aria-label="领料数量" value="${esc(qty)}"><span class="tone-input-group-addon">件</span></div>` +
          `<button type="button" class="tone-btn flat" data-variant="ghost" data-rm-row>移除</button>`;
        rowsWrap.append(line);
      };
      const validatePickRows = () => {
        if (!errEl || !rowsWrap) return;
        const seen = new Set();
        for (const el of rowsWrap.querySelectorAll(".row-editor-line")) {
          const sku = el.querySelector("select")?.value || "";
          if (!sku) continue;
          if (seen.has(sku)) {
            errEl.textContent = `存在重复物料：${sku}，请合并数量或移除重复行`;
            return;
          }
          seen.add(sku);
        }
        errEl.textContent = "";
      };
      appendPickRow();
      if (addRowBtn) addRowBtn.onclick = () => appendPickRow();
      if (rowsWrap) {
        rowsWrap.onclick = (e) => {
          const rm = e.target.closest("[data-rm-row]");
          if (!rm) return;
          rm.closest(".row-editor-line")?.remove();
          if (!rowsWrap.children.length) appendPickRow();
          validatePickRows();
        };
        rowsWrap.onchange = validatePickRows;
      }
      if (siteSel) {
        siteSel.onchange = () => {
          if (!rowsWrap) return;
          for (const sel of rowsWrap.querySelectorAll("select")) {
            const cur = sel.value;
            sel.innerHTML = pickItemOpts(currentSite(), cur);
          }
          validatePickRows();
        };
      }
      if (pasteToggle && pasteBox) {
        pasteToggle.onclick = () => {
          pasteBox.hidden = !pasteBox.hidden;
          if (!pasteBox.hidden) pasteInput?.focus();
        };
      }
      if (pasteApply && pasteInput && rowsWrap) {
        pasteApply.onclick = () => {
          const parsed = String(pasteInput.value || "")
            .split(/\r?\n/)
            .map((r) => r.trim())
            .filter(Boolean)
            .map((r) => {
              const [sku, qty] = r.split(/[,，\t\s]+/).map((x) => x.trim());
              return { sku, qty };
            });
          if (!parsed.length) return;
          rowsWrap.replaceChildren();
          for (const p of parsed) appendPickRow(p.sku, p.qty);
          pasteBox.hidden = true;
          pasteInput.value = "";
          validatePickRows();
        };
      }
      const syncPickMode = () => {
        const checked = modeRadios.find((r) => r.checked)?.value || "manual";
        const isPlan = checked === "plan";
        if (planWrap) planWrap.style.display = isPlan ? "" : "none";
        if (manualWrap) manualWrap.style.display = isPlan ? "none" : "";
      };
      for (const r of modeRadios) r.onchange = syncPickMode;
      syncPickMode();
      return true;
    }

    case "whIssueSplit": {
      const [docId, lotIndex] = JSON.parse(id);
      const source = issueBalances(s).find((r) => r.doc.id === docId && r.index === lotIndex);
      if (!source || !allow("whIssueSplit")) return true;
      show("核对余料归属",
        notice(esc(docId + " · " + source.doc.sku) + " · 待分配 " + fmt(source.remaining) +
          "。请先登记实退数量，再按原单填写各计划留用量。确认后将用于齐套、补料和完工，不改变仓库库存。") +
        source.planIds.map((pid, i) => field(esc(pid), "qty" + i, "number", 0,
          'min="0" step="0.0001" max="' + source.remaining + '"')).join("") +
        field("核对依据", "ref", "text", "", 'maxlength="80"'),
        (a) => sync({
          type: "whIssueSplit", id: docId, lotIndex, ref: a.ref,
          quantities: source.planIds.map((_, i) => a["qty" + i]),
        }), "确认归属");
      return true;
    }
    case "whReturnPlan":
    case "whReturnTask":
    case "whReturnDoc": {
      const plan = t === "whReturnPlan" && d.plans.find((p) => p.id === id);
      const rows = issueBalances(s).filter((r) => plan ? r.planIds.includes(id)
        : t === "whReturnTask" ? r.task?.id === id : r.doc.id === id);
      const editable = (r) => allow("whReturn") && r.remaining > 0 && !activePick(r.task);
      const canSubmit = rows.some(editable);
      const cards = rows.map((r, i) => {
        const { doc, task, locId } = r;
        const material = s.items.find((it) => it.site === doc.site && it.sku === doc.sku);
        const loc = s.whLocations.find((l) => l.id === locId && l.site === doc.site);
        const history = s.whDocs.filter((x) => x.sourceDocId === doc.id && x.lotIndex === r.index);
        const part = plan && plan.parts.find((m) => m.material === material);
        const name = [doc.sku, material?.name !== doc.sku && material?.name, material?.unit || part?.unit].filter(Boolean).join(" · ");
        return '<section class="tone-card box stack">' +
          '<div class="between"><b>' + esc(name) + '</b>' + tag("可退 " + fmt(r.remaining), r.remaining ? "green" : "purple") + '</div>' +
          '<small>' + esc([doc.id, doc.ref, doc.site, loc?.code || locId || "未上架",
            r.batchNo && "批次 " + r.batchNo, ...r.planIds].filter(Boolean).join(" · ")) + '</small>' +
          '<div>实发 ' + fmt(r.qty) + ' · 已耗 ' + fmt(r.used) + ' · 已退 ' + fmt(r.returned) + '</div>' +
          (part && part.issued > part.need ? '<b>本计划该物料合计多领 ' + fmt(part.issued - part.need) + '</b>' : "") +
          (r.planIds.length > 1 ? notice("历史合并单未按计划拆分，以上为整单数量。请核对所有关联计划后退料。") : "") +
          (r.planIds.length > 1 && editable(r)
            ? btn("核对余料归属", "whIssueSplit:" + JSON.stringify([doc.id, r.index])) : "") +
          (!doc.lots || doc.legacy ? notice("历史出库未记录批次和完整库位，请核对实物、已耗量和退料库位。") : "") +
          history.map((h) => '<small>' + esc([h.id, "退回 " + fmt(h.qty), h.locId || "未上架", h.operator, h.note].join(" · ")) + '</small>').join("") +
          (activePick(task) ? btn("请先取消领料单 " + esc(task.id), "whPick:" + task.id)
            : editable(r) ?
              optField("本次实退数量", "qty" + i, "number", "", 'min="0" step="0.0001" max="' + r.remaining + '" placeholder="留空不退"') +
              '<label class="tone-field">退料库位<select class="tone-input" name="loc' + i + '">' +
              (!locId ? opt("", "未上架（仅回台账）") : !loc?.active ? opt("", "请选择同仓库位") : "") +
              locOptions(doc.site, locId) + '</select></label>' : "") +
          '</section>';
      });
      show("生产退料 · " + esc(id),
        notice(canSubmit ? "请按实收数量登记。确认后增加原仓台账和所选库位库存，已领未退的余料可继续用于生产。" :
          !allow("whReturn") ? "请由仓库或管理员核对实物后确认退料。" : "当前没有可直接退回的物料。") +
          cards.join("") + (canSubmit ? field("退料原因 / 单号", "ref", "text", "", 'maxlength="80" placeholder="例如：计划减量，退回未使用的包材"') : ""),
        canSubmit ? (a) => sync({
          type: "whReturn", id, ref: a.ref,
          rows: rows.flatMap((r, i) => editable(r) && a["qty" + i] ? [{
            docId: r.doc.id, lotIndex: r.index, qty: a["qty" + i], locId: a["loc" + i],
          }] : []),
        }) : null, "确认退料入库");
      return true;
    }

    case "whPick": {
      const task = (s.whPickTasks || []).find((t) => t.id === id);
      if (!task) return true;
      const doneCount = (task.items || []).filter((l) => l.done).length;
      show(
        `领料单 · ${esc(task.id)}`,
        notice(
          `<div class="between"><span>仓库</span><b>${esc(task.site)}</b></div>` +
            `<div class="between"><span>说明</span><b>${esc(task.title)}</b></div>` +
            `<div class="between"><span>状态 / 进度</span><b>${esc(task.status)}（${doneCount} / ${task.items.length} 项）</b></div>` +
            (task.category === "packaging"
              ? `<div class="between"><span>任务类型</span><b>${tag("包装配料", "green")}（拣完自动标识生产计划「已配料」）</b></div>`
              : "") +
            (Array.isArray(task.planIds) && task.planIds.length
              ? `<div class="between"><span>关联生产计划</span><b>${esc(task.planIds.join("、"))}</b></div>`
              : task.planId
                ? `<div class="between"><span>关联生产计划</span><b>${esc(task.planId)}</b></div>`
                : ""),
        ) +
          '<div class="stack">' +
          task.items
            .map(
              (l) =>
                `<div class="tone-card box whScanCard"><div class="between"><b>${esc(l.sku)} · ${esc(l.name || "")}</b>${tag(
                  l.done ? "已消单" : `待拣 ${fmt(Math.round((l.needQty - l.pickedQty) * 10000) / 10000)}${l.unit ? " " + l.unit : ""}`,
                  l.done ? "green" : "orange",
                )}</div><div class="between"><small>推荐库位：${esc(l.locCode || l.locId || "待指定")} · 需领 ${fmt(l.needQty)}${l.unit ? " " + esc(l.unit) : ""} / 已拣 ${fmt(l.pickedQty)}</small>${
                  !l.done && task.status !== "已取消" && allow("whPickDo")
                    ? btn("完成拣料", `whPickDo:${encodeURIComponent(task.id)}|${encodeURIComponent(l.lineId)}`, "primary")
                    : ""
                }</div></div>`,
            )
            .join("") +
          "</div>" +
          (task.items.some((l) => l.pickedQty > 0)
            ? btn("生产退料 / 记录", "whReturnTask:" + task.id) : "") +
          (task.status !== "已完成" && task.status !== "已取消" && allow("whPickCancel")
            ? '<div class="row">' + btn("取消领料单", `whPickCancel:${task.id}`, "") + "</div>"
            : ""),
      );
      return true;
    }

    case "whPickDo": {
      const [taskId, lineId] = String(id || "").split("|").map(decodeURIComponent);
      const task = (s.whPickTasks || []).find((t) => t.id === taskId);
      const line = task?.items?.find((l) => l.lineId === lineId);
      if (!task || !line) return true;
      const remaining = Math.round((line.needQty - line.pickedQty) * 10000) / 10000;
      const isInt = Number.isInteger(remaining);
      const siteLocs = s.whLocations.filter((l) => l.active && l.site === task.site);
      show(
        `完成拣料 · ${esc(line.sku)}`,
        notice(
          `<div class="between"><span>领料单</span><b>${esc(task.id)} · ${esc(line.lineId)}</b></div>` +
            `<div class="between"><span>待拣数量</span><b>${fmt(remaining)}${line.unit ? " " + esc(line.unit) : ""}</b></div>`,
        ) +
          `<label class="tone-field">取货库位<select class="tone-input" name="locId">${siteLocs
            .map((l) => {
              const qtyInBin = s.whStocks
                .filter((w) => w.locId === l.id && w.sku === line.sku)
                .reduce((n, w) => n + w.qty, 0);
              return opt(
                l.id,
                `${l.code}（${l.zone} · 可用 ${fmt(qtyInBin)}）`,
                line.locId || siteLocs[0]?.id,
              );
            })
            .join("")}</select></label>` +
          qtyGroup("本次拣料数量", "qty", remaining, isInt ? 1 : 0.0001, line.unit || "件", isInt ? 1 : "any"),
        (a) =>
          sync({
            type: "whPickDo",
            taskId: task.id,
            lineId: line.lineId,
            locId: a.locId,
            qty: +a.qty,
          }),
        "确认拣料出库",
      );
      return true;
    }

    case "whPickCancel": {
      const task = (s.whPickTasks || []).find((t) => t.id === id);
      if (!task) return true;
      show(
        "取消领料单",
        notice(`确认取消领料单 ${esc(task.id)}？取消后将从 PDA 待办中移除。已拣数量不会自动回库，收回实物后请在本单登记生产退料。`),
        () => sync({ type: "whPickCancel", taskId: task.id }),
        "确认取消",
      );
      return true;
    }

    default:
      return false;
  }
}

function actButton(allow, btn, type, id, cls, label) {
  return allow(type) ? btn(label, `${type}:${id}`, cls) : "";
}
