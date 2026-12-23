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

export function barcodeSvg(raw, label = "") {
  const text = String(raw || "").trim() || "0000";
  let svgHtml = "";
  try {
    const svg = qrWriter.write(text, 128, 128);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "二维码 " + text);
    svgHtml = svg.outerHTML;
  } catch {
    svgHtml = `<div>${text}</div>`;
  }
  return (
    `<div class="whBarcode">` +
    svgHtml +
    `<div class="whBarcodeText">${text}</div>` +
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
  const todayDocs = s.whDocs.filter(
    (doc) => (!site || doc.site === site) && (doc.time || "").slice(0, 10) === today,
  );
  return (
    '<section class="stats">' +
    `<div class="tone-card box stat"><small>库位档案</small><b>${activeLocs}</b><span>共 ${locs.length} 个货位</span></div>` +
    `<div class="tone-card box stat"><small>库位库存</small><b>${fmt(binTotal)}</b><span>台账总计 ${fmt(ledgerTotal)}</span></div>` +
    `<div class="tone-card box stat"><small>未上架台账</small><b>${fmt(unbinned)}</b><span>${unbinned ? "可通过「入库上架」分配库位" : "台账已全部对应库位"}</span></div>` +
    `<div class="tone-card box stat"><small>今日仓储单据</small><b>${todayDocs.length}</b><span>累计流水 ${s.whDocs.filter((doc) => !site || doc.site === site).length} 笔</span></div>` +
    "</section>"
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
          fmt(used),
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
          esc(t.title),
          esc(t.planId || "—"),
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
    const heads = "单号 方向 业务类型 仓库 物料编码 源库位 目标库位 数量 关联单据 操作人 时间";
    const rows = s.whDocs
      .filter((doc) => !site || doc.site === site)
      .map((doc) => [
        "",
        esc(doc.id),
        tag(
          doc.direction,
          doc.direction === "出库"
            ? "orange"
            : doc.direction === "入库"
              ? "green"
              : "purple",
        ),
        esc(doc.bizType),
        esc(doc.site),
        esc(doc.sku),
        esc(locMap.get(doc.locId)?.code || doc.locId),
        esc(doc.toLocId ? locMap.get(doc.toLocId)?.code || doc.toLocId : "—"),
        fmt(doc.qty),
        esc(doc.batchId || doc.planId || doc.ref || "—"),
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

  switch (t) {
    case "whLocation": {
      const editing = id ? s.whLocations.find((l) => l.id === id) : null;
      if (!sites.length && !editing)
        return show("请先在库存管理建档", notice("需先在「库存管理」建立仓库及物料档案，再维护库位。") + btn("打开库存管理", "go:5"));
      show(
        editing ? `编辑库位 · ${esc(editing.code)}` : "新增库位",
        (editing
          ? notice(`仓库：${esc(editing.site)} · 库位编码：${esc(editing.id)} · 货位号：${esc(editing.code)}`)
          : `<label>所属仓库<select class="tone-input" name="site">${sites
              .map((v) => opt(v, v, site || sites[0]))
              .join("")}</select></label>` +
            '<div class="pair">' +
            field("货位号（如 A-01-03）", "code", "text", "") +
            optField("条码编号（留空自动生成）", "id", "text", "", "如 LOC-1A03") +
            "</div>") +
          '<div class="pair">' +
          field("库区（如 A区 · 成品区）", "zone", "text", editing?.zone || "A区 · 成品区") +
          `<label>库位类型<select class="tone-input" name="locType">${locationTypes
            .map((v) => opt(v, v, editing?.type || locationTypes[0]))
            .join("")}</select></label>` +
          "</div>" +
          '<div class="pair">' +
          number("容量上限（0 为不限）", "capacity", 0, editing?.capacity ?? 0) +
          (editing
            ? `<label>状态<select class="tone-input" name="active">${opt("1", "启用", editing.active ? "1" : "")}${opt("0", "停用", editing.active ? "" : "0")}</select></label>`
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
          barcodeSvg(esc(loc.id), `${esc(loc.site)} · ${esc(loc.code)}`) +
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
          barcodeSvg(esc(sku), `${esc(it?.name || "")} · ${esc(loc?.code || locId)}`) +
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
      const selLoc = activeLocs.find((l) => l.id === presetLoc) || activeLocs[0];
      const siteItems = s.items.filter((i) => i.site === selLoc.site);
      if (!siteItems.length)
        return show("仓库暂无物料", notice(`仓库 ${esc(selLoc.site)} 暂无物料档案，请先在「库存管理」建档。`));

      show(
        "入库上架",
        notice("「台账分配上架」将现有未上架台账分配到库位（不重复增加总台账）；「采购/完工/退货入库」将同步增加库存管理台账。") +
          `<label>入库类型<select class="tone-input" name="bizType">${inboundTypes
            .map((v) => opt(v, v))
            .join("")}</select></label>` +
          `<label>目标库位<select class="tone-input" name="locId" id="whInLoc">${locOptions(site, selLoc.id)}</select></label>` +
          `<label>物料编码<select class="tone-input" name="sku" id="whInSku">${siteItems
            .map((i) => {
              const unbinned = Math.max(0, i.stock - binStockTotal(s, i.site, i.sku));
              return opt(
                i.sku,
                `${i.sku} · ${i.name}（台账 ${fmt(i.stock)} / 未上架 ${fmt(unbinned)}）`,
                presetSku || siteItems[0].sku,
              );
            })
            .join("")}</select></label>` +
          '<div class="pair">' +
          number("入库数量", "qty", 1, 1) +
          optField("批次号（可选）", "batchNo", "text", "", "如 LOT-261223") +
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
      if (locSel && skuSel) {
        locSel.onchange = () => {
          const chosen = s.whLocations.find((l) => l.id === locSel.value);
          if (!chosen) return;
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
          `<label>出库类型<select class="tone-input" name="bizType" id="whOutType">${outboundTypes
            .map((v) => opt(v, v))
            .join("")}</select></label>` +
          `<label>拣货库位<select class="tone-input" name="locId" id="whOutLoc">${stockLocs
            .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`, selLoc.id))
            .join("")}</select></label>` +
          `<label>物料编码<select class="tone-input" name="sku" id="whOutSku">${initialItems
            .map(([k, q]) => {
              const it = s.items.find((i) => i.site === selLoc.site && i.sku === k);
              return opt(k, `${k} · ${it?.name || ""}（库位可用 ${fmt(q)}）`, selSku);
            })
            .join("")}</select></label>` +
          `<label id="whOutBatchWrap">关联交付批次（可选，联动发货）<select class="tone-input" name="batchId" id="whOutBatch">${opt("", "不关联交付批次（仅扣减台账）")}${openBatches(selLoc.site, selSku)
            .map((b) => opt(b.id, `${b.id} · ${b.dest} · 可发 ${fmt(b.ready)}`))
            .join("")}</select></label>` +
          number("出库数量", "qty", 1, 1) +
          field("拣货/出库单号", "ref", "text", "拣货出库"),
        (a) =>
          sync({
            type: "whOutbound",
            bizType: a.bizType,
            locId: a.locId,
            sku: a.sku,
            batchId: a.bizType === "交付拣货" ? a.batchId : "",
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
      const refreshBatches = () => {
        const chosen = s.whLocations.find((l) => l.id === locSel.value);
        if (!chosen || !batchSel) return;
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
        `<label>源库位<select class="tone-input" name="locId" id="whMovFrom">${stockLocs
          .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`, selLoc.id))
          .join("")}</select></label>` +
          `<label>物料编码<select class="tone-input" name="sku" id="whMovSku">${initialItems
            .map(([k, q]) => opt(k, `${k}（可用 ${fmt(q)}）`, selSku))
            .join("")}</select></label>` +
          `<label>目标库位<select class="tone-input" name="toLocId" id="whMovTo">${tList
            .map((l) => opt(l.id, `${l.site} · ${l.code}（${l.zone}）`))
            .join("")}</select></label>` +
          number("移动数量", "qty", 1, 1) +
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
          cards = `<div class="whLabelCard"><b>${esc(loc.code)}</b><small>${esc(loc.site)} · ${esc(loc.zone)} · ${esc(loc.type)}</small>${barcodeSvg(esc(loc.id))}</div>`;
      } else if (kind === "sku") {
        const it = s.items.find((i) => i.sku === target);
        cards = `<div class="whLabelCard"><b>${esc(target)}</b><small>${esc(it?.name || "")}</small>${barcodeSvg(esc(target))}</div>`;
      } else {
        const locs = s.whLocations.filter((l) => l.active && (!site || l.site === site));
        cards = locs
          .map(
            (loc) =>
              `<div class="whLabelCard"><b>${esc(loc.code)}</b><small>${esc(loc.site)} · ${esc(loc.zone)} · ${esc(loc.type)}</small>${barcodeSvg(esc(loc.id))}</div>`,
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
          '<div id="whScanMsg" class="notice warn" hidden></div>' +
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
        if (!input || document.activeElement === input) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key.length === 1) {
          input.focus();
          input.value = e.key;
          e.preventDefault();
          renderMatch(input.value);
        }
      };
      modal.addEventListener("keydown", onModalKey);
      modal.addEventListener(
        "close",
        () => {
          stopCam();
          modal.removeEventListener("keydown", onModalKey);
        },
        { once: true },
      );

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
      show(
        "下发领料单（推送至 PDA）",
        notice("下发后，PDA 端「备料任务」列表将实时接收全部领料明细；每完成一项拣料，对应任务自动消除。") +
          `<label>下发方式<select class="tone-input" name="mode" id="whPickMode">${
            openPlans.length
              ? opt("plan", "按生产计划 BOM 一键下发", presetPlanId ? "plan" : "manual")
              : ""
          }${opt("manual", "手工填写领料明细", presetPlanId ? "" : "manual")}</select></label>` +
          (openPlans.length
            ? `<label id="whPickPlanWrap">选择生产计划<select class="tone-input" name="planId" id="whPickPlan">${openPlans
                .map((p) =>
                  opt(
                    p.id,
                    `${p.id} · ${p.site} · ${p.sku}（剩余 ${fmt(p.left)} 件，${p.parts.length} 项子件）`,
                    presetPlanId || openPlans[0].id,
                  ),
                )
                .join("")}</select></label>`
            : "") +
          `<div id="whPickManualWrap" class="stack">` +
          `<label>领料仓库<select class="tone-input" name="site">${sites
            .map((v) => opt(v, v, site || sites[0]))
            .join("")}</select></label>` +
          `<label>领料明细（每行：物料编码,数量，如 MD-3107,80）<textarea class="tone-input" name="lines" rows="4" placeholder="MD-3107,80&#10;CN-3108,60"></textarea></label>` +
          `</div>` +
          optField("领料单说明 / 领料班组", "title", "text", "", "如：一线总装领料"),
        (a) => {
          if (a.mode === "plan" && a.planId) {
            return sync({
              type: "whPickCreate",
              planId: a.planId,
              title: a.title,
            });
          }
          const items = String(a.lines || "")
            .split(/\r?\n/)
            .map((row) => row.trim())
            .filter(Boolean)
            .map((row) => {
              const [sku, qty] = row.split(/[,，\s]+/).map((x) => x.trim());
              return { sku, qty: Number(qty) };
            });
          return sync({
            type: "whPickCreate",
            site: a.site,
            title: a.title || "手工领料单",
            items,
          });
        },
        "下发至 PDA",
      );
      const modeSel = modal.querySelector("#whPickMode");
      const planWrap = modal.querySelector("#whPickPlanWrap");
      const manualWrap = modal.querySelector("#whPickManualWrap");
      const syncPickMode = () => {
        const isPlan = modeSel?.value === "plan";
        if (planWrap) planWrap.style.display = isPlan ? "" : "none";
        if (manualWrap) manualWrap.style.display = isPlan ? "none" : "";
      };
      if (modeSel) {
        modeSel.onchange = syncPickMode;
        syncPickMode();
      }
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
            (task.planId
              ? `<div class="between"><span>关联生产计划</span><b>${esc(task.planId)}</b></div>`
              : ""),
        ) +
          '<div class="stack">' +
          task.items
            .map(
              (l) =>
                `<div class="tone-card box whScanCard"><div class="between"><b>${esc(l.sku)} · ${esc(l.name || "")}</b>${tag(
                  l.done ? "已消单" : `待拣 ${fmt(l.needQty - l.pickedQty)}`,
                  l.done ? "green" : "orange",
                )}</div><div class="between"><small>推荐库位：${esc(l.locCode || l.locId || "待指定")} · 需领 ${fmt(l.needQty)} / 已拣 ${fmt(l.pickedQty)}</small>${
                  !l.done && task.status !== "已取消" && allow("whPickDo")
                    ? btn("完成拣料", `whPickDo:${encodeURIComponent(task.id)}|${encodeURIComponent(l.lineId)}`, "primary")
                    : ""
                }</div></div>`,
            )
            .join("") +
          "</div>" +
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
      const remaining = line.needQty - line.pickedQty;
      const siteLocs = s.whLocations.filter((l) => l.active && l.site === task.site);
      show(
        `完成拣料 · ${esc(line.sku)}`,
        notice(
          `<div class="between"><span>领料单</span><b>${esc(task.id)} · ${esc(line.lineId)}</b></div>` +
            `<div class="between"><span>待拣数量</span><b>${fmt(remaining)}</b></div>`,
        ) +
          `<label>取货库位<select class="tone-input" name="locId">${siteLocs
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
          number("本次拣料数量", "qty", 1, remaining),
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
        notice(`确认取消领料单 ${esc(task.id)}？取消后将从 PDA 待办中移除。`),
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
