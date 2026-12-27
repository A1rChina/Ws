import {
  computeBomLineNeed,
  isPackagingMaterial,
  packagingCodes,
  round4,
} from "./product-bom.mjs";

export const locationTypes = [
  "成品位",
  "半成品位",
  "原料位",
  "拣货位",
  "暂存位",
];
export const inboundTypes = [
  "台账分配上架",
  "采购入库",
  "完工入库",
  "退货入库",
];
export const outboundTypes = ["交付拣货", "生产领料", "其他出库"];

const ensure = (ok, msg) => {
  if (!ok) throw Error(msg);
};

export function ensureWarehouseCollections(s) {
  if (!Array.isArray(s.whLocations)) s.whLocations = [];
  if (!Array.isArray(s.whStocks)) s.whStocks = [];
  if (!Array.isArray(s.whDocs)) s.whDocs = [];
  if (!Array.isArray(s.whPickTasks)) s.whPickTasks = [];
}

export function binStockTotal(s, site, sku) {
  ensureWarehouseCollections(s);
  return s.whStocks
    .filter((w) => w.site === site && w.sku === sku)
    .reduce((n, w) => n + (w.qty || 0), 0);
}

export function locationUsed(s, locId) {
  ensureWarehouseCollections(s);
  return s.whStocks
    .filter((w) => w.locId === locId)
    .reduce((n, w) => n + (w.qty || 0), 0);
}

export function findLocationByScan(s, rawCode) {
  ensureWarehouseCollections(s);
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return null;
  return (
    s.whLocations.find(
      (l) => l.id.toUpperCase() === code || l.code.toUpperCase() === code,
    ) || null
  );
}

function nextDocId(s, prefix) {
  const dayTag = new Date(Date.now() + 28800000)
    .toISOString()
    .slice(2, 10)
    .replaceAll("-", "");
  const ids = new Set(s.whDocs.map((d) => d.id));
  let seq = s.whDocs.length + 1;
  while (ids.has(`${prefix}-${dayTag}-${String(seq).padStart(3, "0")}`)) seq++;
  return `${prefix}-${dayTag}-${String(seq).padStart(3, "0")}`;
}

export function applyWarehouseAction(s, a, user, ctx) {
  ensureWarehouseCollections(s);
  const { analyze, item, word, num } = ctx;
  const now = new Date().toISOString();
  const optText = (v) =>
    typeof v === "string" ? v.trim().slice(0, 120) : "";

  switch (a.type) {
    case "whLocation": {
      const op = a.op || "add";
      if (op === "remove") {
        const loc = s.whLocations.find((l) => l.id === a.id);
        ensure(loc, "库位不存在");
        ensure(locationUsed(s, loc.id) === 0, "库位仍有库存，无法删除");
        s.whLocations = s.whLocations.filter((l) => l.id !== loc.id);
        return `删除库位 ${loc.site} · ${loc.code}`;
      }
      if (op === "update") {
        const loc = s.whLocations.find((l) => l.id === a.id);
        ensure(loc, "库位不存在");
        const active = a.active !== false;
        ensure(
          active || locationUsed(s, loc.id) === 0,
          "库位仍有库存，不能停用",
        );
        const type = word(a.locType || loc.type);
        ensure(locationTypes.includes(type), "库位类型无效");
        const capacity = num(Number(a.capacity ?? loc.capacity ?? 0), 0, 1e7);
        ensure(
          capacity === 0 || capacity >= locationUsed(s, loc.id),
          "容量不能低于当前库位库存",
        );
        loc.zone = word(a.zone);
        loc.type = type;
        loc.capacity = capacity;
        loc.active = active;
        loc.note = optText(a.note);
        return `更新库位 ${loc.site} · ${loc.code}`;
      }
      const site = word(a.site);
      const zone = word(a.zone);
      const code = word(a.code).toUpperCase();
      const id = a.id ? word(a.id).toUpperCase() : `LOC-${code}`;
      const type = word(a.locType || locationTypes[0]);
      ensure(locationTypes.includes(type), "库位类型无效");
      const capacity = num(Number(a.capacity ?? 0), 0, 1e7);
      ensure(
        !s.whLocations.some((l) => l.id.toUpperCase() === id),
        "库位编码重复 " + id,
      );
      ensure(
        !s.whLocations.some(
          (l) => l.site === site && l.code.toUpperCase() === code,
        ),
        `仓库 ${site} 中已有货位 ${code}`,
      );
      s.whLocations.push({
        id,
        site,
        zone,
        code,
        type,
        capacity,
        active: true,
        note: optText(a.note),
      });
      return `新增库位 ${site} · ${zone} · ${code}`;
    }

    case "whInbound": {
      const loc = s.whLocations.find((l) => l.id === a.locId);
      ensure(loc && loc.active, "库位不存在或已停用");
      const sku = word(a.sku);
      const it = item(loc.site, sku);
      const qty = num(Number(a.qty), 1, 1e7);
      const bizType = word(a.bizType || inboundTypes[0]);
      ensure(inboundTypes.includes(bizType), "入库类型无效");
      const ref = word(a.ref);
      ensure(
        loc.capacity === 0 || locationUsed(s, loc.id) + qty <= loc.capacity,
        `超过库位 ${loc.code} 容量上限（${loc.capacity}）`,
      );
      if (bizType === "台账分配上架") {
        const unbinned = it.stock - binStockTotal(s, loc.site, sku);
        ensure(
          qty <= unbinned,
          `超过未上架台账数量（当前未上架 ${Math.max(0, unbinned)}）`,
        );
      } else {
        it.stock += qty;
      }
      const batchNo = optText(a.batchNo);
      const existing = s.whStocks.find(
        (w) =>
          w.site === loc.site &&
          w.locId === loc.id &&
          w.sku === sku &&
          (w.batchNo || "") === batchNo,
      );
      if (existing) {
        existing.qty += qty;
        existing.updatedAt = now;
      } else {
        s.whStocks.push({
          site: loc.site,
          locId: loc.id,
          sku,
          qty,
          batchNo,
          updatedAt: now,
        });
      }
      const docId = a.id ? word(a.id) : nextDocId(s, "IN");
      ensure(!s.whDocs.some((d) => d.id === docId), "单号重复 " + docId);
      s.whDocs.unshift({
        id: docId,
        direction: "入库",
        bizType,
        site: loc.site,
        sku,
        locId: loc.id,
        toLocId: "",
        qty,
        batchId: "",
        planId: optText(a.planId),
        ref,
        operator: user.name,
        time: now,
        note: optText(a.note),
      });
      return `${bizType} · ${loc.code} +${qty}（${sku}）· ${ref}`;
    }

    case "whOutbound": {
      const loc = s.whLocations.find((l) => l.id === a.locId);
      ensure(loc, "库位不存在");
      const sku = word(a.sku);
      const it = item(loc.site, sku);
      const qty = num(Number(a.qty), 1, 1e7);
      const bizType = word(a.bizType || outboundTypes[0]);
      ensure(outboundTypes.includes(bizType), "出库类型无效");
      const ref = word(a.ref);
      const batchNo = optText(a.batchNo);
      const binRows = s.whStocks.filter(
        (w) =>
          w.site === loc.site &&
          w.locId === loc.id &&
          w.sku === sku &&
          (!batchNo || (w.batchNo || "") === batchNo),
      );
      const binQty = binRows.reduce((n, w) => n + w.qty, 0);
      ensure(qty <= binQty, `库位 ${loc.code} 可用库存不足（当前 ${binQty}）`);

      let linkedBatchId = "";
      if (bizType === "交付拣货" && a.batchId) {
        const b = s.batches.find((x) => x.id === a.batchId);
        ensure(b, "关联交付批次不存在");
        ensure(
          b.site === loc.site && b.sku === sku,
          "交付批次的仓库或物料编码与库位不一致",
        );
        const r = analyze(s).batches.find((x) => x.id === b.id);
        ensure(r && qty <= r.ready, `超过交付批次可发数量（可发 ${r?.ready || 0}）`);
        r.item.stock -= qty;
        b.sent += qty;
        linkedBatchId = b.id;
      } else {
        ensure(qty <= it.stock, `超过库存台账数量（台账 ${it.stock}）`);
        it.stock -= qty;
      }

      let left = qty;
      for (const w of binRows) {
        if (left <= 0) break;
        const take = Math.min(w.qty, left);
        w.qty -= take;
        w.updatedAt = now;
        left -= take;
      }
      s.whStocks = s.whStocks.filter((w) => w.qty > 0);

      const docId = a.id ? word(a.id) : nextDocId(s, "OUT");
      ensure(!s.whDocs.some((d) => d.id === docId), "单号重复 " + docId);
      s.whDocs.unshift({
        id: docId,
        direction: "出库",
        bizType,
        site: loc.site,
        sku,
        locId: loc.id,
        toLocId: "",
        qty,
        batchId: linkedBatchId,
        planId: optText(a.planId),
        ref,
        operator: user.name,
        time: now,
        note: optText(a.note),
      });
      return (
        `${bizType} · ${loc.code} -${qty}（${sku}）` +
        (linkedBatchId ? ` · 批次 ${linkedBatchId}` : "") +
        ` · ${ref}`
      );
    }

    case "whMove": {
      const from = s.whLocations.find((l) => l.id === a.locId);
      const to = s.whLocations.find((l) => l.id === a.toLocId);
      ensure(from && to && to.active, "源库位或目标库位无效");
      ensure(from.id !== to.id, "源库位与目标库位不能相同");
      ensure(from.site === to.site, "暂仅支持同仓库内库位移动");
      const sku = word(a.sku);
      item(from.site, sku);
      const qty = num(Number(a.qty), 1, 1e7);
      const ref = word(a.ref || "库位移动");
      ensure(
        to.capacity === 0 || locationUsed(s, to.id) + qty <= to.capacity,
        `超过目标库位 ${to.code} 容量上限（${to.capacity}）`,
      );
      const batchNo = optText(a.batchNo);
      const binRows = s.whStocks.filter(
        (w) =>
          w.site === from.site &&
          w.locId === from.id &&
          w.sku === sku &&
          (!batchNo || (w.batchNo || "") === batchNo),
      );
      const binQty = binRows.reduce((n, w) => n + w.qty, 0);
      ensure(qty <= binQty, `源库位 ${from.code} 库存不足（当前 ${binQty}）`);

      let left = qty;
      for (const w of binRows) {
        if (left <= 0) break;
        const take = Math.min(w.qty, left);
        w.qty -= take;
        w.updatedAt = now;
        left -= take;
      }
      s.whStocks = s.whStocks.filter((w) => w.qty > 0);

      const target = s.whStocks.find(
        (w) =>
          w.site === to.site &&
          w.locId === to.id &&
          w.sku === sku &&
          (w.batchNo || "") === batchNo,
      );
      if (target) {
        target.qty += qty;
        target.updatedAt = now;
      } else {
        s.whStocks.push({
          site: to.site,
          locId: to.id,
          sku,
          qty,
          batchNo,
          updatedAt: now,
        });
      }

      const docId = a.id ? word(a.id) : nextDocId(s, "MOV");
      ensure(!s.whDocs.some((d) => d.id === docId), "单号重复 " + docId);
      s.whDocs.unshift({
        id: docId,
        direction: "移库",
        bizType: "库位移动",
        site: from.site,
        sku,
        locId: from.id,
        toLocId: to.id,
        qty,
        batchId: "",
        planId: "",
        ref,
        operator: user.name,
        time: now,
        note: optText(a.note),
      });
      return `移库 · ${from.code} → ${to.code} · ${qty}（${sku}）`;
    }

    case "whPickCreate": {
      const dayTag = new Date(Date.now() + 28800000)
        .toISOString()
        .slice(2, 10)
        .replaceAll("-", "");
      const pickIds = new Set(s.whPickTasks.map((t) => t.id));
      let seq = s.whPickTasks.length + 1;
      while (pickIds.has(`PK-${dayTag}-${String(seq).padStart(3, "0")}`)) seq++;
      const id = a.id ? word(a.id) : `PK-${dayTag}-${String(seq).padStart(3, "0")}`;
      ensure(!pickIds.has(id), "领料单号重复 " + id);

      const suggestLoc = (siteName, skuCode) => {
        const bins = s.whStocks
          .filter((w) => w.site === siteName && w.sku === skuCode && w.qty > 0)
          .sort((x, y) => y.qty - x.qty);
        const locId =
          bins[0]?.locId ||
          s.whLocations.find((l) => l.active && l.site === siteName)?.id ||
          "";
        const loc = s.whLocations.find((l) => l.id === locId);
        return { locId, locCode: loc?.code || locId || "待指定" };
      };

      let site = "";
      let planId = "";
      let planIds = [];
      let category = "production";
      let title = "";
      let lines = [];

      if (a.scope === "packaging" && Array.isArray(a.planIds) && a.planIds.length) {
        category = "packaging";
        const uniquePlanIds = [...new Set(a.planIds.map((x) => word(String(x))))];
        ensure(uniquePlanIds.length > 0 && uniquePlanIds.length <= 200, "每次请选择 1–200 张生产计划");
        const analyzedPlans = analyze(s).plans;
        const targets = uniquePlanIds.map((pid) => {
          const p = analyzedPlans.find((x) => x.id === pid);
          ensure(p && p.left > 0, `生产计划不存在或已全部完工：${pid}`);
          return p;
        });
        const sitesSet = new Set();
        planIds = targets.map((p) => p.id);
        planId = planIds[0];

        const codes = packagingCodes(s.packMaterials);
        const agg = new Map();
        for (const plan of targets) {
          let matched = false;
          for (const part of plan.parts || []) {
            const subLines = Array.isArray(part.lines) && part.lines.length ? part.lines : [part];
            const packSubs = subLines.filter(line => isPackagingMaterial(line, codes));
            if (!packSubs.length) continue;
            const need = round4(
              packSubs.reduce((sum, sub) => sum + computeBomLineNeed(sub, plan.left).need, 0),
            );
            if (need <= 0) continue;
            const skuKey = String(part.sku || "").toUpperCase();
            matched = true;
            sitesSet.add(codes.get(skuKey) || plan.site || "");
            if (!agg.has(skuKey)) {
              agg.set(skuKey, {
                sku: part.sku,
                name: part.material?.name || part.name || part.sku,
                unit: part.unit || part.material?.unit || "",
                ruleLabel: part.ruleLabel || "",
                needQty: 0,
              });
            }
            const cur = agg.get(skuKey);
            cur.needQty = round4(cur.needQty + need);
          }
          ensure(matched, "计划未匹配启用的包材：" + plan.id);
        }
        ensure(sitesSet.size === 1, "包材分属不同仓库，请按同一仓库分别下发包装领料单");
        site = [...sitesSet][0];
        ensure(site && (!a.site || site === a.site), "请核对包材领料仓库");
        const missingSkus = [];
        for (const entry of agg.values()) {
          const matched = s.items.find(
            (i) => i.site === site && String(i.sku || "").toUpperCase() === String(entry.sku || "").toUpperCase(),
          );
          if (!matched) missingSkus.push(entry.sku);
          else entry.sku = matched.sku;
        }
        ensure(
          !missingSkus.length,
          `仓库 ${site} 中缺少包装物料档案：${missingSkus.join("、")}，请先建档或改用「确认发料 / 已配料」`,
        );

        title = optText(a.title) || `包装配料 · ${planIds.length} 张计划`;
        lines = [...agg.values()]
          .sort((x, y) => x.sku.localeCompare(y.sku, "zh-CN"))
          .map((m, idx) => {
            const loc = suggestLoc(site, m.sku);
            return {
              lineId: "L" + (idx + 1),
              sku: m.sku,
              name: m.name,
              unit: m.unit,
              ruleLabel: m.ruleLabel,
              locId: loc.locId,
              locCode: loc.locCode,
              needQty: m.needQty,
              pickedQty: 0,
              done: false,
            };
          });
        for (const pid of planIds) {
          const rawPlan = s.plans.find((p) => p.id === pid);
          if (rawPlan) {
            rawPlan.packStatus = "待拣料";
            rawPlan.packTaskId = id;
            rawPlan.packRef = id;
          }
        }
      } else if (a.planId) {
        const plan = analyze(s).plans.find((p) => p.id === a.planId);
        ensure(plan && plan.left > 0, "生产计划不存在或已全部完工");
        ensure(plan.parts.length > 0, "该生产计划尚未维护 BOM 子件");
        site = plan.site;
        planId = plan.id;
        planIds = [plan.id];
        title = optText(a.title) || `生产领料 · ${plan.id}（${plan.sku}）`;
        lines = plan.parts.map((m, idx) => {
          const needQty = m.need !== undefined ? m.need : round4(m.rate * plan.left);
          const loc = suggestLoc(site, m.sku);
          return {
            lineId: "L" + (idx + 1),
            sku: m.sku,
            name: m.material?.name || m.sku,
            unit: m.unit || "",
            locId: loc.locId,
            locCode: loc.locCode,
            needQty,
            pickedQty: 0,
            done: false,
          };
        });
      } else {
        site = word(a.site);
        title = word(a.title || "生产领料单");
        ensure(
          Array.isArray(a.items) && a.items.length > 0 && a.items.length <= 50,
          "领料单需包含 1–50 项物料",
        );
        lines = a.items.map((row, idx) => {
          const sku = word(row.sku);
          const it = item(site, sku);
          const needQty = num(Number(row.qty), 1, 1e7);
          let locId = optText(row.locId);
          let locCode = "";
          if (locId) {
            const loc = s.whLocations.find((l) => l.id === locId && l.site === site);
            ensure(loc, "指定的库位不属于该仓库：" + locId);
            locCode = loc.code;
          } else {
            const sug = suggestLoc(site, sku);
            locId = sug.locId;
            locCode = sug.locCode;
          }
          return {
            lineId: "L" + (idx + 1),
            sku,
            name: it.name,
            locId,
            locCode,
            needQty,
            pickedQty: 0,
            done: false,
          };
        });
      }

      s.whPickTasks.unshift({
        id,
        category,
        planId,
        planIds,
        site,
        title,
        status: "待拣料",
        createdBy: user.name,
        createdAt: now,
        items: lines,
      });
      return `下发${category === "packaging" ? "包装" : ""}领料单 ${id} · ${site} · 共 ${lines.length} 项`;
    }

    case "whPickDo": {
      const task = s.whPickTasks.find((t) => t.id === a.taskId);
      ensure(task && task.status !== "已取消" && task.status !== "已完成", "领料单不存在或已结束");
      const line = task.items.find((l) => l.lineId === a.lineId);
      ensure(line && !line.done, "该领料项已完成或不存在");
      const remaining = round4(line.needQty - line.pickedQty);
      const rawQty = Number(a.qty ?? remaining);
      ensure(
        Number.isFinite(rawQty) && rawQty > 0 && rawQty <= remaining + 1e-9,
        `请输入大于 0 且不超过 ${remaining} 的数量`,
      );
      const qty = Number.isInteger(remaining) && Number.isInteger(rawQty)
        ? num(rawQty, 1, remaining)
        : round4(Math.min(rawQty, remaining));
      const locId = optText(a.locId) || line.locId;
      ensure(locId, "请先选择取货库位");
      const loc = s.whLocations.find((l) => l.id === locId && l.site === task.site);
      ensure(loc, "取货库位不存在或不属于仓库 " + task.site);
      const it = item(task.site, line.sku);

      const binRows = s.whStocks.filter(
        (w) => w.site === task.site && w.locId === loc.id && w.sku === line.sku,
      );
      const binQty = round4(binRows.reduce((n, w) => n + w.qty, 0));
      ensure(qty <= binQty + 1e-9, `库位 ${loc.code} 可用库存不足（当前 ${binQty}）`);
      ensure(qty <= it.stock + 1e-9, `超过库存台账数量（台账 ${it.stock}）`);

      it.stock = round4(Math.max(0, it.stock - qty));
      let left = qty;
      for (const w of binRows) {
        if (left <= 1e-9) break;
        const take = round4(Math.min(w.qty, left));
        w.qty = round4(w.qty - take);
        w.updatedAt = now;
        left = round4(left - take);
      }
      s.whStocks = s.whStocks.filter((w) => w.qty > 1e-9);

      line.pickedQty = round4(line.pickedQty + qty);
      if (line.pickedQty + 1e-9 >= line.needQty) line.done = true;
      task.status = task.items.every((l) => l.done) ? "已完成" : "部分完成";

      if (task.status === "已完成" && task.category === "packaging") {
        const linkedPlanIds =
          Array.isArray(task.planIds) && task.planIds.length
            ? task.planIds
            : task.planId
              ? [task.planId]
              : [];
        for (const pid of linkedPlanIds) {
          const rawPlan = s.plans.find((p) => p.id === pid);
          if (rawPlan) {
            rawPlan.packStatus = "已配料";
            rawPlan.packedAt = now;
            rawPlan.packedBy = user.name;
            rawPlan.packTaskId = task.id;
            rawPlan.packRef = task.id;
            rawPlan.packMode = "pick";
          }
        }
      }

      const docId = nextDocId(s, "OUT");
      s.whDocs.unshift({
        id: docId,
        direction: "出库",
        bizType: task.category === "packaging" ? "包装领料拣料" : "领料单拣料",
        site: task.site,
        sku: line.sku,
        locId: loc.id,
        toLocId: "",
        qty,
        batchId: "",
        planId: task.planId || "",
        ref: `${task.id} · ${line.lineId}`,
        operator: user.name,
        time: now,
        note: task.title,
      });
      return `${task.category === "packaging" ? "包装领料" : "领料拣料"} · ${task.id} ${line.sku} -${qty}（${loc.code}）${task.status === "已完成" && task.category === "packaging" ? " · 关联计划已标识「已配料」" : ""}`;
    }

    case "whPickCancel": {
      const task = s.whPickTasks.find((t) => t.id === a.taskId);
      ensure(task && task.status !== "已完成" && task.status !== "已取消", "领料单已完成或已取消");
      task.status = "已取消";
      if (task.category === "packaging") {
        const linkedPlanIds =
          Array.isArray(task.planIds) && task.planIds.length
            ? task.planIds
            : task.planId
              ? [task.planId]
              : [];
        for (const pid of linkedPlanIds) {
          const rawPlan = s.plans.find((p) => p.id === pid);
          if (rawPlan && rawPlan.packTaskId === task.id && rawPlan.packStatus === "待拣料") {
            rawPlan.packStatus = "";
            rawPlan.packTaskId = "";
            rawPlan.packRef = "";
          }
        }
      }
      return `取消领料单 ${task.id}`;
    }

    default:
      throw Error("未知仓储操作");
  }
}
