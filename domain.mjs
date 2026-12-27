import { importInstant } from "./instant.mjs";
import {
  kinds,
  demandSources,
  ensureDemandCollections,
  analyzeDemands,
  applyDemandAction,
  matchMappings,
  parsePeriod,
  isoWeekPeriod,
  demandTier,
} from "./demand.mjs";
import {
  locationTypes,
  inboundTypes,
  outboundTypes,
  ensureWarehouseCollections,
  binStockTotal,
  locationUsed,
  findLocationByScan,
  applyWarehouseAction,
} from "./warehouse.mjs";
import {
  buildProductBomCatalog,
  calculatePackagingForPlans,
  computeBomLineNeed,
  findBomForPlan,
  isPackagingMaterial,
  packagingCodes,
  round4,
} from "./product-bom.mjs";
export {
  kinds,
  demandSources,
  parsePeriod,
  matchMappings,
  isoWeekPeriod,
  demandTier,
  locationTypes,
  inboundTypes,
  outboundTypes,
  ensureWarehouseCollections,
  binStockTotal,
  locationUsed,
  findLocationByScan,
};
export const day = (n = 0) =>
  new Date(Date.now() + 28800000 + n * 86400000).toISOString().slice(0, 10);
export const monthKey = (offset = 0) => {
  const [y, m] = day().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 7);
};
export const blank = () => ({
  version: 0,
  packMaterials: [],
  items: [],
  orders: [],
  batches: [],
  plans: [],
  logs: [],
  demandRevisions: [],
  partMappings: [],
  demandOffsets: [],
  customerInfos: [],
  whLocations: [],
  whStocks: [],
  whDocs: [],
  whPickTasks: [],
});
export const rights = {
  仓库: [
    "instant",
    "importStock",
    "inventory",
    "count",
    "ship",
    "finish",
    "packIssue",
    "whLocation",
    "whInbound",
    "whOutbound",
    "whMove",
    "whPickCreate",
    "whPickDo",
    "whPickCancel",
  ],
  技术: ["packMaterial", "packaging", "importStock", "item", "bom", "partMapping"],
  物料计划: ["lead", "packIssue", "whPickCreate"],
  交付计划: [
    "order",
    "reviseDemand",
    "confirmDemand",
    "offsetDemand",
    "customerInfo",
    "batch",
    "reviseBatch",
    "receive",
  ],
  生产计划: ["plan", "planBatch", "revise", "cancelPlan", "packIssue", "whPickCreate", "whPickCancel"],
  只读: [],
};
export const can = (role, type) =>
  role === "管理员" || rights[role]?.includes(type);
export const key = (site, sku) => JSON.stringify([site, sku]);
export function sample() {
  const s = blank();
  const products = [
    "星环氛围灯总成",
    "前门饰板灯 · 左",
    "仪表板导光条",
    "车门线束总成",
    "顶棚阅读灯",
    "中控氛围灯",
    "发光模组",
    "12PIN 连接器",
    "RGB 灯珠",
    "导光材料",
  ];
  const sites = ["一厂 · 主仓", "二厂 · 主仓", "苏州三方仓"];
  const code = (i) =>
    ["AF", "AF", "LS", "WH", "LS", "AF", "MD", "CN", "LD", "PM"][i] +
    "-" +
    (3101 + i);
  for (const [j, site] of sites.entries())
    products.slice(0, j === 2 ? 6 : 10).forEach((name, i) => {
      const parts = [[6, 7], [6], [9], [7], [8], [6], [8]][i] || [];
      s.items.push({
        name,
        site,
        sku: code(i),
        stock: [
          [520, 260, 840, 400, 510, 420, 320, 210, 1500, 600],
          [360, 540, 80, 660, 210, 500, 1800, 1650, 80, 400],
          [640, 210, 230, 560, 420, 120],
        ][j][i],
        lead: i === 7 ? 120 : i === 8 ? 95 : 12,
        bom: parts.map((n) => ({ sku: code(n), rate: n === 8 ? 2 : 1 })),
      });
    });
  const customers = [
    "星海汽车",
    "辰光新能源",
    "远途汽车",
    "澜川汽车",
    "华越汽车",
  ];
  const projects = ["X1 平台", "E3 车型", "T9 SUV", "L5 轿跑", "H7 纯电"];
  customers.forEach((customer, idx) => {
    for (let k = 0; k < 6; k++) {
      s.customerInfos.push({
        id: `CI-${idx + 1}-${k + 1}`,
        customer,
        project: projects[idx],
        customerSite: customer + "基地",
        part: "OEM-" + (60201 + k),
        dest: customer + "总装仓",
        defaultSource: (idx + k) % 3 === 0 ? "邮件" : "SRM",
        note: "",
      });
    }
  });
  const volumes = [
    1200, 860, 1600, 1100, 1850, 1450, 950, 1500, 900, 1300, 1850, 1400, 2100,
    1750,
  ];
  volumes.forEach((q, i) => {
    const sku = code(i % 6),
      site = sites[i % 2],
      due = day(i - 7),
      id = "PO-" + day().slice(2, 7).replace("-", "") + "-" + (1021 + i),
      cIdx = i % 5,
      customer = customers[cIdx],
      part = "OEM-" + (60201 + (i % 6));
    s.orders.push({
      id,
      customer,
      project: projects[cIdx],
      customerInfoId: `CI-${cIdx + 1}-${(i % 6) + 1}`,
      customerSite: customer + "基地",
      dest: customer + "总装仓",
      kind: kinds[0],
      part,
      qty: q + 200,
      period: due,
      source: i % 3 === 0 ? "邮件" : "SRM",
      owner: ["林晓", "李明", "陈星"][i % 3],
    });
    const shipped =
      i < 5 ? q : [600, 320, 840, 380, 0, 620, 400, 220, 0][i - 5] || 0;
    s.batches.push({
      id: "DL-" + (26001 + i),
      po: id,
      sku,
      site,
      qty: q,
      when: due + "T" + (i % 2 ? "14:30" : "09:00"),
      dest: customer + "总装仓",
      sent: shipped,
      received: i < 5 ? q : i === 5 ? 500 : 0,
    });
    if (i >= 5 && i !== 8 && i !== 12) {
      const prodIdx = i % 6;
      const startDate = day(i - 8);
      s.plans.push({
        id: "PP-" + (1701 + i),
        project: ["X1 平台", "E3 车型", "T9 SUV", "L5 轿跑", "H7 纯电", "X1 平台"][prodIdx],
        productName: products[prodIdx],
        customerCode: "OEM-" + (60201 + prodIdx),
        sku,
        site,
        qty: q,
        done: [600, 320, 350, 0, 200, 360][i - 5] || 0,
        startDate,
        due: startDate,
        owner: "王磊",
      });
    }
  });
  [1, 2, 3].forEach((offset, idx) => {
    const p = parsePeriod(monthKey(offset));
    s.orders.push({
      id: `FC-10${offset}`,
      customer: customers[0],
      project: projects[0],
      customerInfoId: "CI-1-1",
      customerSite: customers[0] + "基地",
      dest: customers[0] + "总装仓",
      part: "OEM-60201",
      qty: [4800, 5200, 5000][idx],
      kind: kinds[1],
      ...p,
      owner: "林晓",
      source: "SRM",
      rev: 1,
      status: "生效中",
    });
  });
  s.orders.push({
    id: "WK-101",
    customer: customers[0],
    project: projects[0],
    customerInfoId: "CI-1-1",
    customerSite: customers[0] + "基地",
    dest: customers[0] + "总装仓",
    part: "OEM-60201",
    qty: 1200,
    kind: kinds[2],
    ...parsePeriod(isoWeekPeriod(Date.now() + 28800000 + 7 * 86400000)),
    owner: "林晓",
    source: "SRM",
    rev: 1,
    status: "生效中",
  });
  s.orders.push({
    id: "DY-101",
    customer: customers[0],
    project: projects[0],
    customerInfoId: "CI-1-1",
    customerSite: customers[0] + "基地",
    dest: customers[0] + "总装仓",
    part: "OEM-60201",
    qty: 400,
    kind: kinds[3],
    granularity: "day",
    rawPeriod: day(2),
    period: day(2),
    periodEnd: day(2),
    owner: "林晓",
    source: "邮件",
    rev: 1,
    status: "生效中",
  });
  customers.forEach((customer, idx) => {
    for (let k = 0; k < 6; k++) {
      const part = "OEM-" + (60201 + k);
      const sku = code(k);
      const primarySite = sites[k % 2];
      s.partMappings.push({
        id: `PM-${idx + 1}-${k + 1}`,
        customer,
        part,
        customerSite: "",
        site: primarySite,
        sku,
        scheme: "量产主方案 V2",
        priority: 1,
        canProduce: true,
        canDeliver: true,
        effectiveFrom: day(-30),
        effectiveTo: "",
        approvalRef: "ECN-2026-0" + (k + 1),
        note: "默认交付主工厂方案",
      });
    }
  });
  s.partMappings.push({
    id: "PM-ALT-01",
    customer: customers[0],
    part: "OEM-60201",
    customerSite: "",
    site: sites[2],
    sku: code(0),
    scheme: "三方仓备货消耗方案 V1",
    priority: 2,
    canProduce: false,
    canDeliver: true,
    effectiveFrom: day(-90),
    effectiveTo: day(60),
    approvalRef: "ECN-2026-00",
    note: "仅消耗苏州三方仓已有库存，不可新增生产",
  });
  const firstPo = s.orders.find(
    (o) =>
      o.customer === customers[0] &&
      o.part === "OEM-60201" &&
      o.kind === kinds[0],
  );
  if (firstPo) {
    s.demandOffsets.push({
      id: "OF-101",
      parentId: "FC-101",
      childId: firstPo.id,
      qty: Math.min(firstPo.qty, 4800),
      confirmedBy: "林晓",
      confirmedAt: new Date().toISOString(),
      note: "月度预测转正式 PO 冲抵",
    });
  }
  s.demandRevisions.push({
    id: "DR-DEMO-001",
    time: new Date().toISOString(),
    user: "林晓",
    source: "SRM",
    ref: "SRM 月度滚动需求发布",
    mode: "manual",
    scope: null,
    state: "已生效",
    summary: {
      added: 3,
      increased: 0,
      decreased: 0,
      adjusted: 0,
      zeroed: 0,
      cancelled: 0,
      unchanged: 0,
      conflicts: 0,
      pendingConfirm: 0,
    },
    lines: [
      {
        orderId: "FC-101",
        part: "OEM-60201",
        rawPeriod: monthKey(1),
        prevQty: null,
        nextQty: 4800,
        action: "新增",
        applied: true,
      },
      {
        orderId: "WK-101",
        part: "OEM-60201",
        rawPeriod: isoWeekPeriod(Date.now() + 28800000 + 7 * 86400000),
        prevQty: null,
        nextQty: 1200,
        action: "新增",
        applied: true,
      },
      {
        orderId: "DY-101",
        part: "OEM-60201",
        rawPeriod: day(2),
        prevQty: null,
        nextQty: 400,
        action: "新增",
        applied: true,
      },
    ],
  });
  const locSeed = [
    ["LOC-1A01", sites[0], "A区 · 成品区", "A-01-01", "成品位", 2000],
    ["LOC-1A02", sites[0], "A区 · 成品区", "A-01-02", "成品位", 2000],
    ["LOC-1B01", sites[0], "B区 · 原料区", "B-01-01", "原料位", 5000],
    ["LOC-1P01", sites[0], "P区 · 拣货区", "P-01-01", "拣货位", 1200],
    ["LOC-2A01", sites[1], "A区 · 成品区", "A-01-01", "成品位", 2500],
    ["LOC-2B01", sites[1], "B区 · 原料区", "B-01-01", "原料位", 5000],
    ["LOC-3A01", sites[2], "三方 · 成品区", "C-01-01", "成品位", 3000],
  ];
  locSeed.forEach(([id, site, zone, code, type, capacity]) => {
    s.whLocations.push({
      id,
      site,
      zone,
      code,
      type,
      capacity,
      active: true,
      note: "",
    });
  });
  const nowIso = new Date().toISOString();
  s.items.forEach((it, idx) => {
    const siteLocs = s.whLocations.filter((l) => l.site === it.site);
    if (!siteLocs.length || !it.stock) return;
    const isMaterial = idx % 10 >= 6;
    const targetLoc =
      siteLocs.find((l) =>
        isMaterial ? l.type === "原料位" : l.type === "成品位",
      ) || siteLocs[0];
    s.whStocks.push({
      site: it.site,
      locId: targetLoc.id,
      sku: it.sku,
      qty: it.stock,
      batchNo: "LOT-" + day(-idx % 5).replaceAll("-", "").slice(2),
      updatedAt: nowIso,
    });
  });
  s.whDocs.push(
    {
      id: "IN-261223-001",
      direction: "入库",
      bizType: "台账分配上架",
      site: sites[0],
      sku: code(0),
      locId: "LOC-1A01",
      toLocId: "",
      qty: 520,
      batchId: "",
      planId: "",
      ref: "期初库位初始化",
      operator: "演示管理员",
      time: nowIso,
      note: "",
    },
    {
      id: "OUT-261223-001",
      direction: "出库",
      bizType: "交付拣货",
      site: sites[0],
      sku: code(0),
      locId: "LOC-1A01",
      toLocId: "",
      qty: 120,
      batchId: s.batches[0]?.id || "",
      planId: "",
      ref: "拣货单 JH-2601",
      operator: "演示管理员",
      time: nowIso,
      note: "",
    },
  );
  s.whPickTasks.push({
    id: "PK-261223-001",
    planId: s.plans[0]?.id || "",
    site: sites[0],
    title: "生产备料 · 一线总装领料",
    status: "待拣料",
    createdBy: "王磊",
    createdAt: nowIso,
    items: [
      {
        lineId: "L1",
        sku: code(6),
        name: products[6],
        locId: "LOC-1B01",
        locCode: "B-01-01",
        needQty: 80,
        pickedQty: 0,
        done: false,
      },
      {
        lineId: "L2",
        sku: code(7),
        name: products[7],
        locId: "LOC-1B01",
        locCode: "B-01-01",
        needQty: 60,
        pickedQty: 0,
        done: false,
      },
    ],
  });
  return s;
}
function ensure(ok, msg) {
  if (!ok) throw Error(msg);
}
const word = (v) => {
  ensure(
    typeof v === "string" && v.trim() && v.length <= 80,
    "文字必填，最多 80 字",
  );
  return v.trim();
};
function num(v, min = 1, max = 1e7) {
  ensure(
    Number.isInteger(v) && v >= min && v <= max,
    "请输入 " + min + " 到 " + max + " 之间的整数",
  );
  return v;
}
function date(v) {
  ensure(
    typeof v === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(v) &&
      isFinite(Date.parse(v)) &&
      new Date(v).toISOString().startsWith(v),
    "日期无效",
  );
  return v;
}
function mergeBomLines(rawLines) {
  const groups = new Map();
  for (const line of rawLines) {
    const skuKey = String(line.sku || "").trim().toUpperCase();
    if (!skuKey) continue;
    let g = groups.get(skuKey);
    if (!g) {
      g = {
        sku: line.sku,
        name: line.name || line.sku,
        unit: line.unit || "",
        spec: line.spec || "",
        rate: 0,
        lines: [],
      };
      groups.set(skuKey, g);
    }
    const num = Number(line.numerator ?? line.rate) || 0;
    const rawDen = Number(line.denominator);
    const den = Number.isFinite(rawDen) && rawDen > 0 ? rawDen : 1;
    g.rate += num / den;
    g.lines.push({
      ...line,
      numerator: num,
      denominator: den,
      component_name: line.component_name || line.name || "",
    });
  }
  return [...groups.values()];
}

export function planCancellationTasks(s, planId) {
  const pending = [], blocked = [];
  for (const task of s.whPickTasks || []) {
    if (["已取消", "已完成"].includes(task.status)) continue;
    const ids = new Set([task.planId, ...(task.planIds || [])].filter(Boolean));
    if (!ids.has(planId)) continue;
    const shared = ids.size > 1;
    const picked = task.items?.some(line => line.done || line.pickedQty > 0);
    if (shared || picked) blocked.push({ id: task.id, shared, picked });
    else pending.push(task.id);
  }
  return { pending, blocked };
}

export function analyze(s, bomRows = null) {
  const codes = packagingCodes(s.packMaterials);
  ensureDemandCollections(s);
  ensureWarehouseCollections(s);
  const available = new Map(s.items.map((i) => [key(i.site, i.sku), i.stock]));
  const items = new Map(s.items.map((i) => [key(i.site, i.sku), i]));
  const itemsCI = new Map(
    s.items.map((i) => [key(i.site, String(i.sku || "").toUpperCase()), i]),
  );
  const getItem = (site, sku) => {
    if (!site || !sku) return null;
    return (
      items.get(key(site, sku)) ||
      itemsCI.get(key(site, String(sku).toUpperCase())) ||
      null
    );
  };
  const allocate = (site, sku, qty) => {
    const matched = getItem(site, sku);
    if (!matched) return 0;
    const k = key(matched.site, matched.sku),
      rem = available.get(k) ?? 0,
      amount = Math.max(0, Math.min(rem, qty));
    available.set(k, round4(rem - amount));
    return round4(amount);
  };
  const bomCatalog =
    Array.isArray(bomRows) && bomRows.length
      ? buildProductBomCatalog(bomRows)
      : null;
  const orders = analyzeDemands(s);
  const orderMap = new Map(orders.map((o) => [o.id, o]));
  // Actual stock only. Incoming production cannot be shipped until posted.
  const batches = [...s.batches]
    .sort((a, b) => a.when.localeCompare(b.when))
    .map((b) => {
      const o = orderMap.get(b.po),
        ready = allocate(b.site, b.sku, b.qty - b.sent);
      const matchedMapping = o?.mappings?.find(
        (m) => m.site === b.site && m.sku === b.sku,
      );
      return {
        ...b,
        ready,
        gap: b.qty - b.sent - ready,
        order: o,
        mappingValid:
          !o?.mappings?.length || Boolean(matchedMapping?.deliverable),
        late:
          b.received < b.qty &&
          b.when < new Date(Date.now() + 28800000).toISOString().slice(0, 16),
        item: getItem(b.site, b.sku),
      };
    });
  const planDate = (p) => p.startDate || p.due || "";
  const plans = [...s.plans]
    .sort((a, b) => planDate(a).localeCompare(planDate(b)))
    .map((p) => {
      const item = getItem(p.site, p.sku);
      const left = p.cancelledAt ? 0 : p.qty - p.done;
      const unifiedBom = findBomForPlan(p, bomCatalog);
      const legacyBom = item?.bom || [];
      const rawBom = unifiedBom?.length ? unifiedBom : legacyBom;
      const bomSource = unifiedBom?.length
        ? "product_bom"
        : legacyBom.length
          ? "item"
          : "";
      const mergedBom = p.cancelledAt ? [] : mergeBomLines(rawBom);
      let ready = mergedBom.length ? left : 0;
      const parts = mergedBom.map((g) => {
        const material = getItem(item?.site || p.site, g.sku);
        const lineCalcs = g.lines.map((sub) => computeBomLineNeed(sub, left));
        const need = round4(lineCalcs.reduce((sum, c) => sum + c.need, 0));
        const held = material
          ? allocate(material.site, material.sku, need)
          : 0;
        const gap = round4(Math.max(0, need - held));
        const isBox = lineCalcs.some((c) => c.rule === "per_box");
        const ruleLabel =
          lineCalcs.length === 1
            ? lineCalcs[0].ruleLabel
            : isBox
              ? "按整箱"
              : "合并折算";
        const formula = lineCalcs.map((c) => c.formula).join(" + ");
        if (!material) {
          ready = 0;
        } else if (
          g.lines.length === 1 &&
          lineCalcs[0].rule === "per_box" &&
          g.lines[0].numerator > 0
        ) {
          const maxBoxes = Math.floor(
            (held + 1e-9) / g.lines[0].numerator,
          );
          ready = Math.min(ready, maxBoxes * g.lines[0].denominator);
        } else {
          ready = Math.min(
            ready,
            g.rate > 0 ? Math.floor((held + 1e-9) / g.rate) : left,
          );
        }
        return {
          sku: material?.sku || g.sku,
          name: material?.name || g.name || g.sku,
          unit: g.unit || material?.unit || "",
          spec: g.spec || "",
          rate: g.rate,
          lines: g.lines,
          isBox,
          ruleLabel,
          formula,
          material: material || null,
          missingItem: !material,
          need,
          held,
          gap,
        };
      });
      const startDate = planDate(p);
      const packPartCount = parts.filter((m) =>
        (m.lines || [m]).some(line => isPackagingMaterial(line, codes)),
      ).length;
      return {
        ...p,
        startDate,
        due: startDate,
        productName: p.productName || item?.name || p.sku || "未命名产品",
        item,
        unlinked: !item,
        bomSource,
        left,
        ready,
        parts,
        packStatus: p.packStatus || "待配料",
        packedAt: p.packedAt || "",
        packedBy: p.packedBy || "",
        packTaskId: p.packTaskId || "",
        packRef: p.packRef || "",
        packPartCount,
      };
    });
  return { orders, plans, batches, available };
}
export function previewStock(s, { rows, updateExisting, ref }, role) {
  ensure(
    Array.isArray(rows) && rows.length && rows.length <= 500,
    "每批支持 1–500 行库存",
  );
  ensure(typeof updateExisting === "boolean", "请选择导入方式");
  ensure(can(role, updateExisting ? "count" : "item"), "当前岗位无操作权限");
  word(ref);
  const items = new Map(s.items.map((i) => [key(i.site, i.sku), i]));
  const seen = new Set();
  return rows.map((row, index) => {
    try {
      const site = word(row?.site),
        sku = word(row.sku),
        name = word(row.name),
        stock = num(row.stock, 0);
      const k = key(site, sku),
        current = items.get(k);
      ensure(!seen.has(k), "同仓物料编码重复 " + sku);
      seen.add(k);
      if (current) {
        ensure(updateExisting, "已有档案 " + sku + "，请选择更新模式");
        ensure(current.name === name, "编码 " + sku + " 的物料名称与档案不符");
      } else ensure(can(role, "item"), "请先建立物料档案 " + sku);
      return { current, site, sku, name, stock };
    } catch (e) {
      throw Error("第 " + (index + 2) + " 行：" + e.message);
    }
  });
}

export function inventoryPreview(s, { rows, asOf }) {
  ensure(
    Number.isSafeInteger(asOf) && asOf > 0 && asOf <= Date.now(),
    "库存时间无效或晚于当前时间",
  );
  ensure(
    Array.isArray(rows) && rows.length && rows.length <= 500,
    "每批支持 1–500 行库存",
  );
  const index = new Map(s.items.map((i) => [key(i.site, i.sku), i]));
  const seen = new Set();
  return rows.map((row) => {
    const site = word(row.site),
      sku = word(row.sku),
      k = key(site, sku);
    const i = index.get(k);
    ensure(i, "请先建档或检查仓库及编码：" + site + " / " + sku);
    ensure(!seen.has(k), "同仓编码重复：" + site + " / " + sku);
    seen.add(k);
    const stock = num(row.stock, 0);
    ensure(
      !i.erp ||
        asOf > i.erp.asOf ||
        (asOf === i.erp.asOf && stock === i.erp.stock),
      "快照过旧或同一时间数量冲突：" + site + " / " + sku,
    );
    return { i, stock };
  });
}

// Only the scheduled Worker can supply API snapshots.
export function recordInventory(s, snapshot, source, user) {
  const changes = inventoryPreview(s, snapshot).filter(
    ({ i }) => i.erp?.asOf !== snapshot.asOf,
  );
  if (!changes.length) return false;
  const time = new Date().toISOString();
  for (const { i, stock } of changes)
    i.erp = { stock, asOf: snapshot.asOf, source };
  s.version++;
  s.logs.unshift({
    time,
    user,
    type: "inventory",
    ref: source,
    qty: changes.length,
    note: "更新金蝶余额（行），协同台账未变",
  });
  return true;
}

function planSlot(plan) {
  return JSON.stringify([plan.project, plan.sku, plan.customerCode || "", plan.site || "", plan.startDate]);
}

export function apply(
  s,
  a,
  user = { name: "演示管理员", role: "管理员" },
  options = {},
) {
  const bomRows = options?.bomRows ?? null;
  ensure(can(user.role, a.type), "当前岗位无操作权限");
  const item = (site, sku) => {
    const i = s.items.find((i) => i.site === site && i.sku === sku);
    ensure(i, "仓库中没有该编码 " + sku);
    return i;
  };
  const unique = (rows, id) => {
    ensure(!rows.some((r) => r.id === word(id)), "编号重复 " + id);
    return word(id);
  };
  const track = [
    "order",
    "reviseDemand",
    "confirmDemand",
    "batch",
    "reviseBatch",
  ].includes(a.type);
  const before = track
    ? new Map(analyzeDemands(s).map((o) => [o.id, o]))
    : null;
  const batchPo =
    a.type === "reviseBatch" ? s.batches.find((b) => b.id === a.id)?.po : a.po;
  let note = "";
  switch (a.type) {
    case "packMaterial": {
      const rows = s.packMaterials || [];
      if (a.op === "site" || a.op === "status") {
        ensure(Array.isArray(a.codes) && a.codes.length, "请选择包材");
        const selected = new Set(a.codes.map(word));
        ensure(rows.filter(r => selected.has(r.code)).length === selected.size, "包材编码不存在");
        const patch = a.op === "site" ? { site: word(a.site) } : { active: a.active };
        if (a.op === "status") ensure(typeof a.active === "boolean", "状态无效");
        s.packMaterials = rows.map(r => selected.has(r.code) ? { ...r, ...patch } : r);
        const action = a.op === "site" ? "设置仓库 " + patch.site : a.active ? "启用" : "停用";
        note = action + " · " + selected.size + " 种包材 · " + [...selected].slice(0, 5).join("、");
      } else {
        ensure(["create", "edit"].includes(a.op), "操作无效");
        const code = word(a.code);
        const old = rows.find(r => r.code.toUpperCase() === code.toUpperCase());
        if (a.op === "create") ensure(!old, "包材编码已存在，请编辑或重新启用");
        else ensure(old, "包材不存在");
        const spec = a.spec ?? "";
        ensure(typeof spec === "string" && spec.length <= 500, "规格最多 500 字");
        const site = a.site ?? old?.site ?? "包材库";
        const row = {
          code: old?.code ?? code, name: word(a.name), spec: spec.trim(),
          site: site === "" ? "" : word(site), active: old?.active ?? true,
        };
        s.packMaterials = old ? rows.map(r => r === old ? row : r) : [...rows, row];
        note = (old ? "编辑" : "新增") + "包材 " + row.code + " · " + row.name;
      }
      break;
    }
    case "instant":
      return importInstant(s, a, user);
    case "importStock": {
      const batch = previewStock(s, a, user.role);
      const added = batch.filter((r) => !r.current).length;
      const changes = [];
      for (const { current, site, sku, name, stock } of batch) {
        if (current?.stock === stock) continue;
        changes.push({
          site,
          sku,
          before: current?.stock ?? null,
          stock,
        });
        if (current) current.stock = stock;
        else
          s.items.push({
            site,
            sku,
            name,
            stock,
            lead: 0,
            bom: [],
          });
      }
      if (!changes.length) return s;
      s.logs.unshift({
        time: new Date().toISOString(),
        user: user.name,
        type: a.type,
        ref: word(a.ref),
        qty: changes.length,
        changes,
        note: "新增 " + added + " 项，更新 " + (changes.length - added) + " 项",
      });
      s.version++;
      return s;
    }
    case "inventory":
      recordInventory(s, a, "CSV", user.name);
      return s;
    case "item": {
      const site = word(a.site),
        sku = word(a.sku);
      ensure(
        !s.items.some((i) => i.site === site && i.sku === sku),
        "仓库中已有该编码",
      );
      s.items.push({
        site,
        sku,
        name: word(a.name),
        lead: num(a.lead, 0, 3650),
        stock: num(a.stock, 0),
        bom: [],
      });
      break;
    }
    case "lead": {
      const i = item(a.site, a.sku);
      const lead = num(a.lead, 0, 3650);
      note = `${i.lead} 天 → ${lead} 天`;
      i.lead = lead;
      break;
    }
    case "bom": {
      const i = item(a.site, a.sku);
      ensure(Array.isArray(a.bom) && a.bom.length <= 100, "清单格式错误");
      i.bom = a.bom.map((m) => {
        const child = item(a.site, m.sku);
        ensure(
          child !== i && a.bom.filter((x) => x.sku === m.sku).length === 1,
          "物料重复或引用自身",
        );
        return { sku: m.sku, rate: num(m.rate, 1, 10000) };
      });
      const visited = new Set();
      function visit(x) {
        ensure(x !== i, "BOM 循环引用");
        if (visited.has(x)) return;
        visited.add(x);
        x.bom.forEach((m) => visit(item(a.site, m.sku)));
      }
      i.bom.forEach((m) => visit(item(a.site, m.sku)));
      break;
    }
    case "count": {
      const i = item(a.site, a.sku);
      note = i.stock + " → " + num(a.stock, 0) + " · " + word(a.ref);
      i.stock = a.stock;
      break;
    }
    case "order":
    case "reviseDemand":
    case "confirmDemand":
    case "customerInfo":
    case "partMapping":
    case "offsetDemand":
    case "reviseBatch":
      note = applyDemandAction(s, a, user);
      break;
    case "batch": {
      const bulk = a.rows !== undefined;
      const rows = bulk ? a.rows : [a];
      ensure(
        Array.isArray(rows) && rows.length && rows.length <= 500,
        "每次请选择 1 至 500 个交付批次",
      );
      const ids = new Set(s.batches.map((b) => b.id));
      const seen = new Set();
      const pending = rows.map((row, index) => {
        const id = word(bulk ? word(a.id) + "-" + (index + 1) : row.id);
        ensure(!ids.has(id), "编号重复 " + id);
        ids.add(id);
        const o = before.get(row.po);
        ensure(o && o.status !== "已取消", "需求已取消或不存在");
        if (bulk) {
          ensure(
            o.granularity === "month" &&
              o.rawPeriod === a.month &&
              o.project === a.project,
            "请选择同一项目和月份的月度需求",
          );
          const cell = JSON.stringify([o.id, row.when?.slice(0, 10)]);
          ensure(!seen.has(cell), "同一需求行的日期重复");
          seen.add(cell);
        }
        ensure(
          !o.pendingChange,
          "该正式订单有待确认变更，请先确认或驳回后再拆批至交付计划",
        );
        ensure(
          o.kind === kinds[0] &&
            (num(row.qty) <= o.balance || o.granularity === "month"),
          "超过正式订单行剩余数量",
        );
        ensure(
          /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(row.when),
          "到货时间无效",
        );
        date(row.when.slice(0, 10));
        item(row.site, row.sku);
        if (o.mappings?.length) {
          const mapping = o.mappings.find(
            (m) => m.site === row.site && m.sku === row.sku,
          );
          ensure(
            Boolean(mapping?.deliverable),
            "所选内部编码未在有效映射中或当前不可交付",
          );
        }
        return {
          id,
          po: row.po,
          sku: row.sku,
          site: row.site,
          qty: row.qty,
          when: row.when,
          dest: word(row.dest),
          sent: 0,
          received: 0,
        };
      });
      s.batches.push(...pending);
      if (bulk)
        note =
          a.month +
          " · 批量下推 " +
          pending.length +
          " 批，共 " +
          pending.reduce((n, b) => n + b.qty, 0) +
          " 件";
      break;
    }
    case "planBatch": {
      ensure(Array.isArray(a.rows) && a.rows.length && a.rows.length <= 200,
        "一次可保存 1 至 200 张生产计划");
      // Stage single-plan validation and audit entries before publishing one ledger version.
      const draft = { ...s, plans: [...s.plans], logs: [...s.logs] };
      const seen = new Set();
      for (const [index, row] of a.rows.entries()) {
        try {
          ensure(row && typeof row === "object", "计划信息不完整");
          apply(draft, { ...row, type: "plan" }, user);
          const plan = draft.plans.at(-1);
          const slot = planSlot(plan);
          ensure(!seen.has(slot), "同一产品及开工日已在本批计划中，请调整数量或日期");
          seen.add(slot);
          draft.logs[0].ref = plan.id;
        } catch (e) {
          throw Error(`第 ${index + 1} 张计划：${e.message}`);
        }
      }
      s.plans = draft.plans;
      s.logs = draft.logs;
      s.version++;
      return s;
    }
    case "plan": {
      const project =
        typeof a.project === "string" ? a.project.trim().slice(0, 80) : "";
      const productName =
        typeof a.productName === "string"
          ? a.productName.trim().slice(0, 120)
          : "";
      const customerCode =
        typeof a.customerCode === "string"
          ? a.customerCode.trim().slice(0, 80)
          : "";
      const sku = typeof a.sku === "string" ? a.sku.trim().slice(0, 80) : "";
      let site = typeof a.site === "string" ? a.site.trim().slice(0, 80) : "";
      ensure(
        (project && productName) || (site && sku),
        "请选择项目名称和产品",
      );
      if (!site && sku) {
        const skuU = sku.toUpperCase();
        const matched =
          s.items.find((i) => i.sku === sku) ||
          s.items.find((i) => String(i.sku || "").toUpperCase() === skuU);
        if (matched) site = matched.site;
      }
      const matchedItem =
        site && sku
          ? s.items.find((i) => i.site === site && i.sku === sku) ||
            s.items.find(
              (i) =>
                i.site === site &&
                String(i.sku || "").toUpperCase() === sku.toUpperCase(),
            ) ||
            null
          : null;
      if (!project && !productName)
        ensure(matchedItem, "仓库中没有该编码 " + sku);
      if (a.startDate !== undefined && a.startDate !== "") date(a.startDate);
      if (a.due !== undefined && a.due !== "") date(a.due);
      const startDate = date(a.startDate || a.due);
      const rawId =
        typeof a.id === "string" && a.id.trim()
          ? a.id.trim()
          : "PP-" +
            Date.now().toString().slice(-7) +
            (s.plans.length ? "-" + (s.plans.length + 1) : "");
      const planId = unique(s.plans, rawId);
      const planOwner =
        typeof a.owner === "string" && a.owner.trim()
          ? word(a.owner)
          : word(user.name || "计划员");
      const finalName = productName || matchedItem?.name || sku;
      s.plans.push({
        id: planId,
        project,
        productName: finalName,
        customerCode,
        sku,
        site,
        qty: num(a.qty),
        startDate,
        due: startDate,
        owner: planOwner,
        done: 0,
      });
      note = [project, finalName, "开工日 " + startDate]
        .filter(Boolean)
        .join(" · ");
      break;
    }
    case "cancelPlan": {
      const p = s.plans.find(plan => plan.id === a.id);
      ensure(p, "生产计划不存在");
      ensure(!p.cancelledAt, "该生产计划已取消");
      ensure(p.done < p.qty, "已完工计划不能取消");
      const reason = word(a.ref);
      const { pending, blocked } = planCancellationTasks(s, p.id);
      ensure(!blocked.length, "请先处理合并或已拣料的领料单：" + blocked.map(t => t.id).join("、"));
      for (const taskId of pending)
        applyWarehouseAction(s, { type: "whPickCancel", taskId }, user, {});
      p.cancelledAt = new Date().toISOString();
      p.cancelledBy = user.name;
      p.cancelReason = reason;
      p.cancelledQty = p.qty - p.done;
      p.cancelledTaskIds = pending;
      note = `取消 ${p.cancelledQty} 件 · 已完工 ${p.done} 件 · ${reason}` +
        (pending.length ? " · 同步取消领料单 " + pending.join("、") : "");
      break;
    }
    case "revise": {
      const p = s.plans.find((p) => p.id === a.id);
      ensure(!p?.cancelledAt, "已取消的计划不能调整");
      ensure(p && p.done < p.qty, "计划已完成或不存在");
      const prevDate = p.startDate || p.due || "";
      const prevQty = p.qty;
      let nextDate = prevDate;
      if (a.startDate !== undefined && a.startDate !== "") {
        nextDate = date(a.startDate);
      } else if (a.due !== undefined && a.due !== "") {
        nextDate = date(a.due);
      }
      let nextQty = prevQty;
      if (a.qty !== undefined && a.qty !== null && a.qty !== "") {
        nextQty = num(Number(a.qty), Math.max(1, p.done), 1e7);
      }
      const dateChanged = nextDate !== prevDate;
      const qtyChanged = nextQty !== prevQty;
      const resetPack = Boolean(a.resetPackStatus) && p.packStatus === "已配料";
      ensure(dateChanged || qtyChanged || resetPack, "未作任何变更");
      const parts = [];
      if (dateChanged) parts.push(`开工日 ${prevDate} → ${nextDate}`);
      if (qtyChanged) parts.push(`数量 ${prevQty} → ${nextQty}`);
      if (resetPack) {
        p.packStatus = "";
        p.packedAt = "";
        p.packedBy = "";
        p.packRef = "";
        p.packMode = "";
        parts.push("已重置为待配料");
      }
      const refText =
        typeof a.ref === "string" && a.ref.trim()
          ? a.ref.trim().slice(0, 80)
          : "矩阵排产调整";
      parts.push(refText);
      note = parts.join(" · ");
      p.startDate = nextDate;
      p.due = nextDate;
      p.qty = nextQty;
      break;
    }
    case "finish": {
      const p = analyze(s, bomRows).plans.find((p) => p.id === a.id);
      ensure(!p?.cancelledAt, "已取消的计划不能完工");
      ensure(p && p.item, "该计划尚未关联仓库与内部编码，暂不可完工入库");
      ensure(num(a.qty) <= p.ready, "超过齐套可生产数量");
      for (const m of p.parts) {
        ensure(m.material, "仓库中缺少子件档案 " + m.sku);
        const deduct = round4(
          (m.lines || [m]).reduce(
            (sum, sub) => sum + computeBomLineNeed(sub, a.qty).need,
            0,
          ),
        );
        m.material.stock = round4(Math.max(0, m.material.stock - deduct));
      }
      p.item.stock = round4(p.item.stock + a.qty);
      s.plans.find((r) => r.id === a.id).done += a.qty;
      note = word(a.ref);
      break;
    }
    case "packIssue": {
      ensure(
        Array.isArray(a.planIds) && a.planIds.length > 0 && a.planIds.length <= 200,
        "每次请选择 1 至 200 张生产计划",
      );
      const uniqueIds = [...new Set(a.planIds.map((x) => word(String(x))))];
      const targets = uniqueIds.map((pid) => {
        const p = s.plans.find((x) => x.id === pid);
        ensure(p, "生产计划不存在：" + pid);
        ensure(!p.cancelledAt, "已取消的计划不能发料：" + pid);
        return p;
      });
      ensure(
        a.force || targets.some((p) => p.packStatus !== "已配料"),
        "所选生产计划均已标识「已配料」",
      );
      const pendingTargets = a.force
        ? targets
        : targets.filter((p) => p.packStatus !== "已配料");
      const bomCatalog =
        Array.isArray(bomRows) && bomRows.length
          ? buildProductBomCatalog(bomRows)
          : null;
      const calcBySiteSku = new Map();
      const totalPackLines = [];

      if (bomCatalog) {
        const res = calculatePackagingForPlans(bomCatalog, pendingTargets, s.packMaterials);
        for (const dLine of res.details) {
          if (dLine.need <= 0 || !dLine.component_sku) continue;
          totalPackLines.push(dLine);
          const k = JSON.stringify([
            dLine.site || "",
            String(dLine.component_sku).toUpperCase(),
          ]);
          const prev = calcBySiteSku.get(k);
          if (prev) prev.need = round4(prev.need + dLine.need);
          else
            calcBySiteSku.set(k, {
              site: dLine.site || "",
              sku: dLine.component_sku,
              name: dLine.component_name || dLine.component_sku,
              unit: dLine.unit || "",
              need: dLine.need,
            });
        }
      } else {
        const codes = packagingCodes(s.packMaterials);
        const analyzedPlans = analyze(s, bomRows).plans;
        for (const rawPlan of pendingTargets) {
          const ap = analyzedPlans.find((x) => x.id === rawPlan.id);
          if (!ap) continue;
          for (const part of ap.parts || []) {
            const subLines =
              Array.isArray(part.lines) && part.lines.length ? part.lines : [part];
            const packSubs = subLines.filter(line => isPackagingMaterial(line, codes));
            if (!packSubs.length) continue;
            const need = round4(
              packSubs.reduce(
                (sum, sub) => sum + computeBomLineNeed(sub, ap.left).need,
                0,
              ),
            );
            if (need <= 0) continue;
            totalPackLines.push({
              planId: rawPlan.id,
              component_sku: part.sku,
              need,
            });
            const materialSite = codes.get(part.sku.toUpperCase()) || rawPlan.site || "";
            const k = JSON.stringify([
              materialSite,
              String(part.sku).toUpperCase(),
            ]);
            const prev = calcBySiteSku.get(k);
            if (prev) prev.need = round4(prev.need + need);
            else
              calcBySiteSku.set(k, {
                site: materialSite,
                sku: part.sku,
                name: part.name || part.sku,
                unit: part.unit || "",
                need,
              });
          }
        }
      }

      const matchedIds = new Set(totalPackLines.map(line => line.planId));
      for (const plan of pendingTargets)
        ensure(matchedIds.has(plan.id), "计划未匹配启用的包材：" + plan.id);
      const deductStock = a.deductStock !== false;
      const allowShortage = Boolean(a.allowShortage);
      const now = new Date().toISOString();
      const dayTag = new Date(Date.now() + 28800000)
        .toISOString()
        .slice(2, 10)
        .replaceAll("-", "");
      ensureWarehouseCollections(s);
      const docIds = new Set(s.whDocs.map((x) => x.id));
      let seq = s.whDocs.length + 1;
      const nextOutId = () => {
        while (docIds.has(`OUT-${dayTag}-${String(seq).padStart(3, "0")}`)) seq++;
        const next = `OUT-${dayTag}-${String(seq).padStart(3, "0")}`;
        docIds.add(next);
        return next;
      };
      const issueRef =
        typeof a.ref === "string" && a.ref.trim()
          ? a.ref.trim().slice(0, 80)
          : `PG-${dayTag}-${String(s.logs.length + 1).padStart(3, "0")}`;

      const deducted = [];
      const unlinkedSkus = [];
      if (deductStock && calcBySiteSku.size) {
        const findItem = (siteName, skuCode) => {
          const u = String(skuCode || "").toUpperCase();
          if (siteName) {
            const exact = s.items.find(
              (i) => i.site === siteName && String(i.sku || "").toUpperCase() === u,
            );
            return exact || null;
          }
          return s.items.find((i) => String(i.sku || "").toUpperCase() === u) || null;
        };
        const plansToDeduct = [];
        for (const reqLine of calcBySiteSku.values()) {
          const it = findItem(reqLine.site, reqLine.sku);
          if (!it) {
            unlinkedSkus.push(reqLine.sku);
            continue;
          }
          if (!allowShortage && it.stock + 1e-9 < reqLine.need) {
            throw Error(
              `包装物料库存不足：${it.sku}（${it.name}）需 ${reqLine.need}，当前台账 ${it.stock}`,
            );
          }
          const takeQty = round4(Math.min(it.stock, reqLine.need));
          plansToDeduct.push({ it, reqLine, takeQty });
        }
        for (const { it, reqLine, takeQty } of plansToDeduct) {
          if (takeQty <= 0) continue;
          it.stock = round4(Math.max(0, it.stock - takeQty));
          let left = takeQty;
          const bins = s.whStocks
            .filter((w) => w.site === it.site && w.sku === it.sku && w.qty > 0)
            .sort((x, y) => y.qty - x.qty);
          let lastLocId = bins[0]?.locId || "";
          for (const w of bins) {
            if (left <= 1e-9) break;
            const take = round4(Math.min(w.qty, left));
            w.qty = round4(w.qty - take);
            w.updatedAt = now;
            lastLocId = w.locId;
            left = round4(left - take);
          }
          s.whStocks = s.whStocks.filter((w) => w.qty > 1e-9);
          deducted.push({ sku: it.sku, qty: takeQty });
          s.whDocs.unshift({
            id: nextOutId(),
            direction: "出库",
            bizType: "包装发料",
            site: it.site,
            sku: it.sku,
            locId: lastLocId,
            toLocId: "",
            qty: takeQty,
            batchId: "",
            planId: pendingTargets.map((p) => p.id).join(","),
            ref: issueRef,
            operator: user.name,
            time: now,
            note: `包装配料发料（${pendingTargets.length} 张计划）`,
          });
        }
      }

      for (const p of pendingTargets) {
        p.packStatus = "已配料";
        p.packedAt = now;
        p.packedBy = user.name;
        p.packRef = issueRef;
        p.packMode = "direct";
      }
      note = [
        issueRef,
        `${pendingTargets.length} 张计划已配料`,
        deductStock
          ? `扣减 ${deducted.length} 种包材`
          : "仅标识已配料（未扣库存）",
        unlinkedSkus.length ? `未建档 ${unlinkedSkus.length} 项` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      break;
    }
    case "ship":
    case "receive": {
      const b = s.batches.find((b) => b.id === a.id);
      ensure(b, "批次不存在");
      if (a.type === "ship") {
        const r = analyze(s).batches.find((r) => r.id === a.id);
        ensure(num(a.qty) <= r.ready, "超过分配库存");
        r.item.stock -= a.qty;
        b.sent += a.qty;
      } else {
        ensure(num(a.qty) <= b.sent - b.received, "超过在途数量");
        b.received += a.qty;
      }
      note = word(a.ref);
      break;
    }
    case "whLocation":
    case "whInbound":
    case "whOutbound":
    case "whMove":
    case "whPickCreate":
    case "whPickDo":
    case "whPickCancel":
      note = applyWarehouseAction(s, a, user, {
        analyze: (ledger) => analyze(ledger, bomRows),
        item,
        word,
        num,
      });
      break;
    default:
      throw Error("未知操作");
  }
  const deliveryChanges = [];
  if (track)
    for (const o of analyzeDemands(s)) {
      if (o.kind !== kinds[0] || o.granularity !== "month") continue;
      const old = before.get(o.id);
      if (
        old &&
        old.qty === o.qty &&
        old.status === o.status &&
        old.allocated === o.allocated &&
        batchPo !== o.id
      )
        continue;
      const extraDelta = o.extra - (old?.extra || 0);
      deliveryChanges.push({
        po: o.id,
        month: o.rawPeriod,
        demand: o.qty,
        allocated: o.allocated,
        extra: o.extra,
        extraDelta,
        remaining: o.balance,
        status: o.status,
      });
      if (batchPo === o.id)
        note += ` · ${o.id} ${o.rawPeriod} · 本次追加变动 ${extraDelta} · 当前追加 ${o.extra} · 未下推 ${o.balance}`;
    }
  s.version++;
  s.logs.unshift({
    ...(deliveryChanges.length ? { deliveryChanges } : {}),
    time: new Date().toISOString(),
    user: user.name,
    type: a.type,
    ref: a.id || a.sku || "",
    site: a.site || "",
    qty: a.type === "cancelPlan" ? s.plans.find(p => p.id === a.id).cancelledQty : a.qty || "",
    note,
  });
  if (s.logs.length > 2000) s.logs.length = 2000;
  return s;
}
