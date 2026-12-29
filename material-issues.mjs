import { round4 } from "./product-bom.mjs";

const issueTypes = new Set([
  "包装发料",
  "包装领料拣料",
  "领料单拣料",
  "生产领料",
]);

export function taskPlans(task) {
  return task.planIds?.length ? task.planIds : task.planId ? [task.planId] : [];
}

export function activePick(task) {
  return task && !["已完成", "已取消"].includes(task.status);
}

// Split actual withdrawals in dispatch order, including split picks and unbinned stock.
export function issueLots(bins, qty, shares, offset = 0) {
  const lots = [];
  let bin = 0,
    inBin = bins[0]?.qty || 0;
  for (const share of shares) {
    let left = round4(Math.min(qty, share.qty - offset));
    offset = round4(offset - share.qty);
    while (left > 0) {
      const row = bins[bin];
      const take = row ? Math.min(left, inBin) : left;
      if (take > 0) {
        lots.push({
          planId: share.planId,
          locId: row?.locId || "",
          batchNo: row?.batchNo || "",
          qty: take,
        });
        qty = round4(qty - take);
        left = round4(left - take);
      }
      inBin = round4(inBin - take);
      if (!inBin) inBin = bins[++bin]?.qty || 0;
    }
    if (!qty) break;
  }
  if (qty) throw Error("领料分配数量与出库数量不符");
  return lots;
}

// Older merged documents have no per-plan breakdown. Keep their balance shared.
export function issueBalances(s) {
  const returned = new Map();
  const tasks = new Map();
  const taskRefs = new Map();
  for (const t of s.whPickTasks || []) {
    tasks.set(t.id, t);
    for (const l of t.items) taskRefs.set(t.id + " · " + l.lineId, t);
  }
  for (const d of s.whDocs || []) {
    if (!d.sourceDocId) continue;
    const key = JSON.stringify([d.sourceDocId, d.lotIndex]);
    returned.set(key, round4((returned.get(key) || 0) + d.qty));
  }
  const rows = [];
  for (const doc of s.whDocs || []) {
    if (doc.direction !== "出库" || !issueTypes.has(doc.bizType)) continue;
    const task = doc.taskId
      ? tasks.get(doc.taskId)
      : doc.bizType.endsWith("拣料")
        ? taskRefs.get(doc.ref)
        : null;
    const plans = task
      ? taskPlans(task)
      : doc.planId
        ? doc.planId.split(",")
        : [];
    const lots = doc.lots || [{ locId: doc.locId, qty: doc.qty }];
    lots.forEach((lot, index) => {
      if (!lot.qty) return;
      const planIds = lot.planId ? [lot.planId] : plans;
      const back = returned.get(JSON.stringify([doc.id, index])) || 0;
      const used = doc.consumed?.[index] || 0;
      rows.push({
        doc,
        index,
        task,
        planIds,
        locId: lot.locId,
        batchNo: lot.batchNo || "",
        qty: lot.qty,
        returned: back,
        used,
        remaining: round4(lot.qty - back - used),
      });
    });
  }
  return rows;
}

export function clearPacking(p) {
  p.packStatus =
    p.packedAt =
    p.packedBy =
    p.packRef =
    p.packMode =
    p.packTaskId =
      "";
}
