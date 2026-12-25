export const PACKAGING_COLUMNS = [
  { key: "project", label: "项目名称", required: true },
  { key: "customer_code", label: "客户编码", required: true },
  { key: "sku", label: "内部编码", required: true },
  { key: "product_name", label: "产品名称", required: true },
  { key: "package_code", label: "包装编码", required: true },
  { key: "package_name", label: "包装名称", required: true },
  { key: "category", label: "包装类别", required: false },
  { key: "spec", label: "包装规格", required: false },
  { key: "capacity", label: "单箱包装数量", required: true, numeric: true },
  { key: "usage", label: "使用数量", required: true, numeric: true },
];

const numFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const fmtNum = (n) => numFmt.format(n);

// Guard Math.ceil against floating-point representation drift (e.g. 30 * 0.1 = 3.0000000000000004).
export function ceilSafe(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil(value - 1e-9);
}

const cleanText = (v, max = 120) => {
  if (v == null) return "";
  if (typeof v !== "string" && typeof v !== "number")
    throw Error("文本字段格式无效");
  return String(v).trim().slice(0, max);
};

export function normalizeBomRow(input = {}) {
  const project = cleanText(input.project, 80);
  const customer_code = cleanText(input.customer_code, 80);
  const sku = cleanText(input.sku, 80);
  const product_name = cleanText(input.product_name, 120);
  const package_code = cleanText(input.package_code, 80);
  const package_name = cleanText(input.package_name, 120);
  const category = cleanText(input.category, 60);
  const spec = cleanText(input.spec, 120);

  const rawCap = input.capacity;
  const rawUsage = input.usage;
  const capacity =
    rawCap === "" || rawCap == null ? NaN : Number(rawCap);
  const usage =
    rawUsage === "" || rawUsage == null ? NaN : Number(rawUsage);

  if (!project) throw Error("请填写项目名称");
  if (!customer_code) throw Error("请填写客户编码");
  if (!sku) throw Error("请填写内部编码");
  if (!product_name) throw Error("请填写产品名称");
  if (!package_code) throw Error("请填写包装编码");
  if (!package_name) throw Error("请填写包装名称");
  if (!Number.isFinite(capacity) || capacity <= 0)
    throw Error("单箱包装数量须为大于 0 的数字");
  if (!Number.isFinite(usage) || usage < 0)
    throw Error("使用数量须为大于或等于 0 的数字");
  if (capacity > 1e8 || usage > 1e8)
    throw Error("单箱包装数量或使用数量超出合理范围");

  return {
    project,
    customer_code,
    sku,
    product_name,
    package_code,
    package_name,
    category,
    spec,
    capacity,
    usage,
  };
}

export function normalizeDbRow(row) {
  return {
    id: row.id,
    project: String(row.project ?? "").trim(),
    customer_code: String(row.customer_code ?? "").trim(),
    sku: String(row.sku ?? "").trim(),
    product_name: String(row.product_name ?? "").trim(),
    package_code: String(row.package_code ?? "").trim(),
    package_name: String(row.package_name ?? "").trim(),
    category: String(row.category ?? "").trim(),
    spec: String(row.spec ?? "").trim(),
    capacity: Number(row.capacity),
    usage: Number(row.usage),
    updated_at: String(row.updated_at ?? ""),
    updated_by: String(row.updated_by ?? ""),
  };
}

/**
 * Automatically determines how a packaging BOM line should be calculated
 * from its fields without requiring the user to pick a calculation method:
 *
 * - "zero": usage === 0 -> always 0.
 * - "per_piece": capacity === 1 OR usage is a positive integer multiple of capacity
 *   (e.g. 100 PE bags per 100-pc box -> 1 bag/pc; 200 pads per 100-pc box -> 2 pads/pc).
 *   Calculated as ceil(qty * usage / capacity) to avoid wasting full boxes of per-piece consumables.
 * - "per_box": all box-level/shared materials (e.g. cartons, dividers, trays, labels, pallets, tape).
 *   Calculated as ceil(ceil(qty / capacity) * usage).
 */
export function inferCalcRule({ capacity, usage }) {
  if (!Number.isFinite(capacity) || capacity <= 0 || !Number.isFinite(usage) || usage < 0) {
    return { mode: "invalid", label: "数据异常", reason: "单箱数量或使用数量无效" };
  }
  if (usage === 0) {
    return { mode: "zero", label: "无需领料", reason: "使用数量为 0" };
  }
  const rate = usage / capacity;
  const isIntRate =
    usage >= capacity && Math.abs(rate - Math.round(rate)) < 1e-9;
  if (capacity === 1 || isIntRate) {
    const perUnit = capacity === 1 ? usage : Math.round(rate);
    return {
      mode: "per_piece",
      label: "按件折算",
      rate: usage / capacity,
      reason: `每件 ${fmtNum(perUnit)} 个（按实际件数计算）`,
    };
  }
  return {
    mode: "per_box",
    label: "按箱配套",
    rate,
    reason:
      usage < 1
        ? `多箱共用（每箱 ${fmtNum(usage)}，向上取整）`
        : `随箱配套（每箱 ${fmtNum(usage)}，按整箱数计算）`,
  };
}

export function computeLineNeed(part, qty) {
  const boxes = qty > 0 ? ceilSafe(qty / part.capacity) : 0;
  const rule = inferCalcRule(part);
  const theoretical = qty > 0 ? (qty * part.usage) / part.capacity : 0;
  let need = 0;
  let formula = "0";

  if (qty <= 0 || rule.mode === "zero") {
    need = 0;
    formula = qty <= 0 ? "计划为 0" : "用量为 0";
  } else if (rule.mode === "per_piece") {
    need = ceilSafe(theoretical);
    formula = `⌈${fmtNum(qty)} × ${fmtNum(part.usage)} ÷ ${fmtNum(part.capacity)}⌉`;
  } else {
    need = ceilSafe(boxes * part.usage);
    formula = `⌈${fmtNum(boxes)}箱 × ${fmtNum(part.usage)}⌉`;
  }

  return {
    rule: rule.mode,
    ruleLabel: rule.label,
    ruleReason: rule.reason,
    boxes,
    rate: part.usage / part.capacity,
    theoretical,
    need,
    formula,
  };
}

export function productIdOf(row) {
  return JSON.stringify([row.project, row.customer_code, row.sku]);
}

export function buildPackagingCatalog(rawRows = []) {
  const rows = rawRows.map(normalizeDbRow);
  const products = new Map();
  const projects = new Set();
  const categories = new Set();
  const codes = new Set();
  const warnings = [];

  for (const row of rows) {
    if (
      !row.project ||
      !row.customer_code ||
      !row.sku ||
      !row.product_name ||
      !row.package_code ||
      !row.package_name ||
      !Number.isFinite(row.capacity) ||
      row.capacity <= 0 ||
      !Number.isFinite(row.usage) ||
      row.usage < 0
    ) {
      warnings.push(
        `记录 #${row.id ?? "?"} 字段不完整或数值异常（${row.sku || "未知编码"} / ${row.package_code || "未知包材"}）`,
      );
      continue;
    }

    const id = productIdOf(row);
    if (!products.has(id)) {
      products.set(id, {
        id,
        project: row.project,
        customer: row.customer_code,
        sku: row.sku,
        name: row.product_name,
        parts: new Map(),
        errors: [],
      });
    }
    const product = products.get(id);
    if (
      product.name.replace(/\s+/g, "") !== row.product_name.replace(/\s+/g, "")
    ) {
      const msg = `${row.project} · ${row.sku} 产品名称不一致（"${product.name}" 与 "${row.product_name}"）`;
      warnings.push(msg);
      product.errors.push(msg);
    }

    const codeKey = row.package_code.toUpperCase();
    if (product.parts.has(codeKey)) {
      const existing = product.parts.get(codeKey);
      const msg = `${row.project} · ${row.sku} · 包装编码 ${row.package_code} 重复（记录 #${existing.id} 与 #${row.id}）`;
      warnings.push(msg);
      product.errors.push(msg);
    } else {
      product.parts.set(codeKey, {
        id: row.id,
        code: row.package_code,
        title: row.package_name,
        kind: row.category,
        spec: row.spec,
        capacity: row.capacity,
        usage: row.usage,
        rule: inferCalcRule(row),
      });
    }

    projects.add(row.project);
    if (row.category) categories.add(row.category);
    codes.add(codeKey);
  }

  return {
    rows,
    products,
    projects: [...projects].sort((a, b) => a.localeCompare(b, "zh-CN")),
    categories: [...categories].sort((a, b) => a.localeCompare(b, "zh-CN")),
    count: codes.size,
    warnings,
  };
}

export function calculatePackaging(catalog, plans) {
  const seen = new Set();
  const details = [];
  const totals = new Map();

  for (const [i, { id, qty }] of plans.entries()) {
    const prefix = `第 ${i + 1} 项：`;
    const product = catalog.products.get(id);
    if (!product) throw Error(prefix + "请选择项目和产品");
    if (seen.has(id)) throw Error(prefix + "产品重复，请合并计划数量");
    seen.add(id);
    if (!Number.isSafeInteger(qty) || qty < 0)
      throw Error(prefix + "计划数量须为非负整数");
    if (product.errors.length)
      throw Error(prefix + product.errors.join("；"));

    for (const part of product.parts.values()) {
      const calc = computeLineNeed(part, qty);
      if (!Number.isSafeInteger(calc.need) || !Number.isSafeInteger(calc.boxes))
        throw Error(prefix + "计算超出安全范围");
      details.push({
        ...part,
        project: product.project,
        name: product.name,
        customer: product.customer,
        sku: product.sku,
        qty,
        ...calc,
      });
      if (!calc.need) continue;
      const key = part.code.toUpperCase();
      if (!totals.has(key)) {
        totals.set(key, {
          code: part.code,
          title: part.title,
          kind: part.kind,
          spec: part.spec,
          projects: new Set(),
          products: new Set(),
          need: 0,
        });
      }
      const total = totals.get(key);
      total.need += calc.need;
      if (!Number.isSafeInteger(total.need)) throw Error("合计超出安全范围");
      total.projects.add(product.project);
      total.products.add(product.sku);
    }
  }

  return {
    details,
    totals: [...totals.values()].sort((a, b) =>
      a.code.localeCompare(b.code, "zh-CN"),
    ),
  };
}

/**
 * Parses multi-line pasted plan text (tab, comma, or whitespace separated):
 * - 2 columns: 编码(内部编码或客户编码), 数量
 * - 3 columns: 项目, 编码(内部编码或客户编码), 数量
 * - 4 columns: 项目, 客户编码, 内部编码, 数量
 */
export function parsePastedPlans(catalog, text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw Error("请先粘贴计划内容");

  const products = [...catalog.products.values()];
  const parsed = [];
  const merged = new Map();

  for (const [idx, line] of lines.entries()) {
    const lineNo = idx + 1;
    const cols = line.includes("\t")
      ? line.split("\t").map((v) => v.trim())
      : line.split(/[,，]/).map((v) => v.trim());

    // Allow header row on first line to be skipped cleanly.
    if (
      idx === 0 &&
      cols.some((c) => /^(数量|计划数量|qty|件数)$/i.test(c))
    ) {
      continue;
    }

    let project = "";
    let customer = "";
    let skuOrCode = "";
    let rawQty = "";

    if (cols.length === 2) {
      [skuOrCode, rawQty] = cols;
    } else if (cols.length === 3) {
      [project, skuOrCode, rawQty] = cols;
    } else if (cols.length >= 4) {
      [project, customer, skuOrCode, rawQty] = cols;
    } else {
      throw Error(`第 ${lineNo} 行格式无效，请使用制表符或逗号分隔编码与数量`);
    }

    const qty = Number(rawQty);
    if (!Number.isSafeInteger(qty) || qty < 0)
      throw Error(`第 ${lineNo} 行数量须为非负整数：${rawQty}`);

    const matches = products.filter((p) => {
      if (project && p.project !== project) return false;
      if (customer && p.customer !== customer) return false;
      return (
        p.sku === skuOrCode ||
        p.customer === skuOrCode ||
        p.sku.toUpperCase() === skuOrCode.toUpperCase() ||
        p.customer.toUpperCase() === skuOrCode.toUpperCase()
      );
    });

    if (matches.length !== 1) {
      throw Error(
        `第 ${lineNo} 行无法唯一匹配产品（${line}）` +
          (matches.length > 1 ? "，请补充项目名称或客户编码" : "，请核对 BOM 表中是否存在该编码"),
      );
    }

    const target = matches[0];
    if (merged.has(target.id)) {
      merged.get(target.id).qty += qty;
    } else {
      const entry = { id: target.id, project: target.project, qty };
      merged.set(target.id, entry);
      parsed.push(entry);
    }
  }

  if (!parsed.length) throw Error("未识别到有效的计划行");
  return parsed;
}

export function samplePackagingBom() {
  const now = "2026-12-24 09:00:00";
  const rows = [
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "PK-BX-01", "标准外箱", "纸箱", "600×400×300mm", 20, 1],
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "PK-DV-01", "吸塑隔板", "隔板", "580×380mm", 20, 4],
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "PK-BG-01", "防刮PE袋", "包装袋", "280×180mm", 20, 20],
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "PK-LB-01", "外箱条码标", "标签", "100×60mm", 20, 2],
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "PK-PL-01", "木托盘", "托盘", "1200×1000mm", 20, 0.0625],
    ["E3 车型", "OEM-60202", "AF-3102", "前门饰板灯 · 左", "PK-BX-02", "加长外箱", "纸箱", "800×400×250mm", 16, 1],
    ["E3 车型", "OEM-60202", "AF-3102", "前门饰板灯 · 左", "PK-DV-01", "吸塑隔板", "隔板", "580×380mm", 16, 2],
    ["E3 车型", "OEM-60202", "AF-3102", "前门饰板灯 · 左", "PK-BG-02", "气泡保护袋", "包装袋", "650×120mm", 1, 1],
    ["E3 车型", "OEM-60202", "AF-3102", "前门饰板灯 · 左", "PK-PL-01", "木托盘", "托盘", "1200×1000mm", 16, 0.0833],
    ["T9 SUV", "OEM-60203", "LS-3103", "仪表板导光条", "PK-BX-01", "标准外箱", "纸箱", "600×400×300mm", 50, 1],
    ["T9 SUV", "OEM-60203", "LS-3103", "仪表板导光条", "PK-BG-01", "防刮PE袋", "包装袋", "280×180mm", 50, 50],
    ["T9 SUV", "OEM-60203", "LS-3103", "仪表板导光条", "PK-LB-01", "外箱条码标", "标签", "100×60mm", 50, 1],
  ];
  return rows.map((r, i) => ({
    id: i + 1,
    project: r[0],
    customer_code: r[1],
    sku: r[2],
    product_name: r[3],
    package_code: r[4],
    package_name: r[5],
    category: r[6],
    spec: r[7],
    capacity: r[8],
    usage: r[9],
    updated_at: now,
    updated_by: "演示管理员",
  }));
}
