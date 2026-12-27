export const PRODUCT_BOM_COLUMNS = [
  { key: "seq", label: "序", required: false, numeric: true },
  { key: "project", label: "项目", required: true },
  { key: "customer_code", label: "客户编码", required: false },
  { key: "sku", label: "产品编码", required: true },
  { key: "product_name", label: "产品名称", required: true },
  { key: "site", label: "默认仓库", required: false },
  { key: "component_sku", label: "子项物料编码", required: false },
  { key: "component_name", label: "物料名称", required: false },
  { key: "spec", label: "规格型号", required: false },
  { key: "material_attr", label: "物料属性", required: false },
  { key: "unit", label: "单位", required: false },
  { key: "numerator", label: "分子用量", required: false, numeric: true },
  { key: "denominator", label: "分母用量", required: false, numeric: true },
  { key: "note", label: "备注", required: false },
];

const numFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const fmtNum = (n) => (Number.isFinite(Number(n)) ? numFmt.format(Number(n)) : "0");

export function ceilSafe(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil(value - 1e-9);
}

export function round4(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 10000) / 10000;
}

function badInput(message) {
  const err = Error(message);
  err.status = 400;
  return err;
}

const cleanText = (v, max = 200, label = "文本字段") => {
  if (v == null) return "";
  if (typeof v !== "string" && typeof v !== "number")
    throw badInput(`${label}格式无效`);
  const s = String(v).trim();
  if (s.length > max) throw badInput(`${label}长度超过上限（${max} 字）`);
  return s;
};

function parseOptionalNumber(raw, fallback, label) {
  if (raw === "" || raw == null) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw badInput(`${label}须为有效数字`);
  return n;
}

export function normalizeProductBomRow(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw badInput("请求数据格式无效");
  const project = cleanText(input.project, 80, "项目");
  const customer_code = cleanText(input.customer_code, 80, "客户编码");
  const sku = cleanText(input.sku, 80, "产品编码");
  const product_name = cleanText(input.product_name, 120, "产品名称");
  const site = cleanText(input.site, 80, "默认仓库");
  const component_sku = cleanText(input.component_sku, 80, "子项物料编码");
  const component_name = cleanText(input.component_name, 120, "物料名称");
  const spec = cleanText(input.spec, 300, "规格型号");
  const material_attr = cleanText(input.material_attr, 40, "物料属性");
  const unit = cleanText(input.unit, 20, "单位");
  const note = cleanText(input.note, 200, "备注");

  const rawSeq = parseOptionalNumber(input.seq, 0, "序号");
  if (rawSeq < 0 || rawSeq > 1e6) throw badInput("序号须在 0 至 1000000 之间");
  const seq = Math.floor(rawSeq);

  // Accept numerator/denominator (preferred) or legacy qty_per_unit / usage / capacity.
  const rawNum =
    input.numerator !== undefined
      ? input.numerator
      : input.usage !== undefined
        ? input.usage
        : input.qty_per_unit;
  const rawDen =
    input.denominator !== undefined
      ? input.denominator
      : input.capacity !== undefined
        ? input.capacity
        : 1;

  const numerator = parseOptionalNumber(rawNum, 0, "分子用量");
  const denominator = parseOptionalNumber(rawDen, 1, "分母用量");

  if (!project) throw badInput("请填写项目名称");
  if (!product_name) throw badInput("请填写产品名称");
  if (!sku) throw badInput("请填写产品编码");
  if (!Number.isFinite(numerator) || numerator < 0 || numerator > 1e8)
    throw badInput("分子用量须为 0 或大于 0 的数字");
  if (!Number.isFinite(denominator) || denominator <= 0 || denominator > 1e8)
    throw badInput("分母用量须为大于 0 的数字");
  if (!component_sku && numerator > 0)
    throw badInput("填写分子用量时请同时填写子项物料编码");
  if (component_sku && numerator <= 0)
    throw badInput("填写子项物料编码时分子用量须大于 0");
  if (component_sku && component_sku.toUpperCase() === sku.toUpperCase())
    throw badInput("子项物料编码不能引用产品自身");

  return {
    seq,
    project,
    customer_code,
    sku,
    product_name,
    site,
    component_sku,
    component_name: component_sku ? component_name || component_sku : "",
    spec,
    material_attr,
    unit,
    numerator,
    denominator,
    note,
  };
}

export function normalizeProductBomDbRow(row) {
  const numerator = Number(row.numerator ?? row.usage ?? row.qty_per_unit) || 0;
  const rawDen = Number(row.denominator ?? row.capacity);
  const denominator = Number.isFinite(rawDen) && rawDen > 0 ? rawDen : 1;
  return {
    id: row.id,
    seq: Number(row.seq) || 0,
    project: String(row.project ?? "").trim(),
    customer_code: String(row.customer_code ?? "").trim(),
    sku: String(row.sku ?? "").trim(),
    product_name: String(row.product_name ?? "").trim(),
    site: String(row.site ?? "").trim(),
    component_sku: String(row.component_sku ?? "").trim(),
    component_name: String(row.component_name ?? "").trim(),
    spec: String(row.spec ?? "").trim(),
    material_attr: String(row.material_attr ?? "").trim(),
    unit: String(row.unit ?? "").trim(),
    numerator,
    denominator,
    qty_per_unit: denominator > 0 ? round4(numerator / denominator) : 0,
    note: String(row.note ?? "").trim(),
    updated_at: String(row.updated_at ?? ""),
    updated_by: String(row.updated_by ?? ""),
  };
}

const isContinuousUnit = (unit = "") =>
  /^(m|mm|cm|kg|g|l|ml|米|千克|克|升|毫升)$/i.test(String(unit).trim());

/**
 * Packaging materials that round up by whole box (⌈qty ÷ denominator⌉ × numerator):
 * cartons, blister trays, dividers/partitions, grid inserts, EPE foam, desiccant, and bags.
 * Consumables that merely mention box/carton (e.g. 封箱胶带, 外箱标签, 箱贴) are excluded.
 */
export function isCartonMaterial({
  component_name = "",
  name = "",
  spec = "",
  note = "",
} = {}) {
  const text = `${component_name || name} ${spec} ${note}`.trim();
  if (!text) return false;
  if (/(胶带|标签|贴纸|箱贴|标识|装箱单|封箱|贴标|唛头)/.test(text))
    return false;
  return /(纸箱|外箱|内箱|彩盒|卡通箱|瓦楞箱|包装箱|吸塑|托盘|隔板|卡格|珍珠棉|干燥剂|PE袋|包装袋|自封袋)/i.test(
    text,
  );
}

export function packagingCodes(rows = []) {
  return new Map(rows.filter(row => row.active).map(row => [row.code.trim().toUpperCase(), row.site || ""]));
}

export function isPackagingMaterial(line, codes) {
  const code = String(line?.component_sku ?? line?.sku ?? "").trim().toUpperCase();
  return !!code && !!codes?.has(code);
}

/**
 * Unified BOM calculation rule:
 * - numerator === 0: zero
 * - denominator > 1 AND whole-box packaging material (纸箱/吸塑盘/隔板等): whole-box ceiling rounding.
 *   boxes = ceil(qty / denominator), need = ceil(boxes * numerator) [or exact 4dp for continuous units].
 * - otherwise (denominator === 1, or non-box denominator > 1): proportional per-piece usage.
 *   need = qty * numerator / denominator (4dp for M/KG, ceil for discrete Pcs when fractional).
 */
export function inferBomRule({
  numerator,
  denominator,
  unit = "",
  component_name = "",
  name = "",
  spec = "",
  note = "",
}) {
  const num = Number(numerator);
  const den = Number(denominator);
  if (!Number.isFinite(den) || den <= 0 || !Number.isFinite(num) || num < 0) {
    return { mode: "invalid", label: "数据异常", reason: "分子或分母用量无效" };
  }
  if (num === 0) {
    return { mode: "zero", label: "无需领料", reason: "分子用量为 0" };
  }
  if (den > 1 && isCartonMaterial({ component_name, name, spec, note })) {
    return {
      mode: "per_box",
      label: "按整箱",
      rate: num / den,
      reason: `包装按整箱取整：每箱 ${fmtNum(den)} 件用 ${fmtNum(num)}${unit ? " " + unit : ""}`,
    };
  }
  if (den > 1) {
    return {
      mode: "per_piece",
      label: "按比例折算",
      rate: num / den,
      reason: `每 ${fmtNum(den)} 件用 ${fmtNum(num)}${unit ? " " + unit : ""}（按比例折算）`,
    };
  }
  return {
    mode: "per_piece",
    label: "按件折算",
    rate: num / den,
    reason: `每件用 ${fmtNum(num)}${unit ? " " + unit : ""}`,
  };
}

export function computeBomLineNeed(line, qty) {
  const num = Number(line.numerator ?? line.usage ?? line.qty_per_unit) || 0;
  const rawDen = Number(line.denominator ?? line.capacity);
  const den = Number.isFinite(rawDen) && rawDen > 0 ? rawDen : 1;
  const unit = String(line.unit ?? "").trim();
  const rule = inferBomRule({
    numerator: num,
    denominator: den,
    unit,
    component_name: line.component_name || "",
    name: line.name || "",
    spec: line.spec || "",
    note: line.note || "",
  });
  const theoretical = qty > 0 ? (qty * num) / den : 0;
  const boxes =
    qty > 0 && rule.mode === "per_box" ? ceilSafe(qty / den) : 0;
  let need = 0;
  let formula = "0";

  if (qty <= 0 || rule.mode === "zero") {
    need = 0;
    formula = qty <= 0 ? "计划为 0" : "分子为 0";
  } else if (rule.mode === "per_box") {
    const raw = boxes * num;
    need = isContinuousUnit(unit) ? round4(raw) : ceilSafe(raw);
    formula = `⌈${fmtNum(qty)} ÷ ${fmtNum(den)}⌉(${fmtNum(boxes)}箱) × ${fmtNum(num)}`;
  } else {
    need = isContinuousUnit(unit) ? round4(theoretical) : ceilSafe(theoretical);
    formula =
      den > 1
        ? `${fmtNum(qty)} × ${fmtNum(num)} ÷ ${fmtNum(den)}`
        : `${fmtNum(qty)} × ${fmtNum(num)}`;
  }

  return {
    rule: rule.mode,
    ruleLabel: rule.label,
    ruleReason: rule.reason,
    boxes,
    rate: num / den,
    theoretical: round4(theoretical),
    need,
    formula,
  };
}

/**
 * Matches a production plan to its BOM lines in a product_bom catalog.
 */
export function findBomForPlan(plan, bomCatalog) {
  if (!plan || !bomCatalog?.products?.length) return null;
  const proj = String(plan.project || "").trim();
  const sku = String(plan.sku || "").trim();
  const cust = String(plan.customerCode || plan.customer_code || "").trim();
  const prodName = String(plan.productName || plan.product_name || "").trim();
  const site = String(plan.site || "").trim();

  if (sku) {
    if (proj) {
      const exact = bomCatalog.byKey.get(productKey(proj, sku, cust));
      if (exact?.bom?.length) return exact.bom;
    }
    const projL = proj.toLowerCase();
    const skuU = sku.toUpperCase();
    const custU = cust.toUpperCase();

    if (proj && cust) {
      const m = bomCatalog.products.find(
        (pr) =>
          pr.bom?.length &&
          pr.project.toLowerCase() === projL &&
          pr.sku.toUpperCase() === skuU &&
          pr.customer_code.toUpperCase() === custU,
      );
      if (m) return m.bom;
    }
    if (proj) {
      const matches = bomCatalog.products.filter(
        (pr) =>
          pr.bom?.length &&
          pr.project.toLowerCase() === projL &&
          pr.sku.toUpperCase() === skuU,
      );
      if (matches.length) {
        const sameSite = site && matches.find((pr) => pr.site === site);
        return (sameSite || matches[0]).bom;
      }
    }
    const skuMatches = bomCatalog.products.filter(
      (pr) => pr.bom?.length && pr.sku.toUpperCase() === skuU,
    );
    if (skuMatches.length) {
      const sameSite = site && skuMatches.find((pr) => pr.site === site);
      return (sameSite || skuMatches[0]).bom;
    }
  }
  if (prodName) {
    const byName = bomCatalog.products.filter(
      (pr) =>
        pr.bom?.length &&
        pr.product_name === prodName &&
        (!proj || pr.project === proj),
    );
    if (byName.length) {
      const sameSite = site && byName.find((pr) => pr.site === site);
      return (sameSite || byName[0]).bom;
    }
  }
  return null;
}

/**
 * Computes packaging material needs directly from production plans using the unified product_bom catalog.
 * Whole-box packaging materials (isCartonMaterial && denominator > 1) round up by full box;
 * other registered materials calculate proportionally.
 */
export function calculatePackagingForPlans(catalog, plans = [], materials = []) {
  const codes = packagingCodes(materials);
  const details = [];
  const totals = new Map();
  const planResults = [];

  for (const plan of plans) {
    if (!plan || plan.cancelledAt) continue;
    const rawQty =
      plan.left !== undefined
        ? Number(plan.left)
        : Number(plan.qty) - Number(plan.done || 0);
    const planQty =
      Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 0;
    const bomLines = findBomForPlan(plan, catalog) || [];
    const packLines = bomLines.filter(line => isPackagingMaterial(line, codes));
    const lineDetails = [];

    if (planQty > 0) {
      for (const line of packLines) {
        const calc = computeBomLineNeed(line, planQty);
        const componentSku = line.sku || line.component_sku || "";
        const componentName = line.name || line.component_name || componentSku;
        const entry = {
          planId: plan.id || "",
          startDate: plan.startDate || plan.due || "",
          site: codes.get(componentSku.toUpperCase()) || plan.site || "",
          project: plan.project || "",
          customer_code: plan.customerCode || plan.customer_code || "",
          sku: plan.sku || "",
          product_name: plan.productName || plan.product_name || plan.sku || "",
          planQty,
          seq: line.seq || 0,
          component_sku: componentSku,
          component_name: componentName,
          spec: line.spec || "",
          unit: line.unit || "",
          numerator: Number(line.numerator ?? line.rate) || 0,
          denominator: Number(line.denominator) || 1,
          note: line.note || "",
          isBox: calc.rule === "per_box",
          ...calc,
        };
        details.push(entry);
        lineDetails.push(entry);
        if (calc.need <= 0 || !componentSku) continue;
        const key = componentSku.toUpperCase();
        let agg = totals.get(key);
        if (!agg) {
          agg = {
            key,
            code: componentSku,
            name: componentName,
            spec: line.spec || "",
            unit: line.unit || "",
            need: 0,
            theoretical: 0,
            roundExtra: 0,
            hasBox: false,
            hasAux: false,
            planIds: new Set(),
            projects: new Set(),
            sites: new Set(),
            lines: 0,
            details: [],
          };
          totals.set(key, agg);
        }
        agg.need = round4(agg.need + calc.need);
        agg.theoretical = round4(agg.theoretical + calc.theoretical);
        if (calc.rule === "per_box") agg.hasBox = true;
        else agg.hasAux = true;
        if (plan.id) agg.planIds.add(plan.id);
        if (plan.project) agg.projects.add(plan.project);
        if (entry.site) agg.sites.add(entry.site);
        agg.lines += 1;
        agg.details.push(entry);
      }
    }

    planResults.push({
      plan,
      planQty,
      hasBom: bomLines.length > 0,
      packLineCount: packLines.length,
      details: lineDetails,
      boxLineCount: lineDetails.filter((d) => d.isBox).length,
    });
  }

  return {
    planResults,
    details,
    totals: [...totals.values()]
      .map((t) => ({
        ...t,
        roundExtra: round4(Math.max(0, t.need - t.theoretical)),
        ruleKind:
          t.hasBox && t.hasAux ? "mixed" : t.hasBox ? "box" : "aux",
        planIds: [...t.planIds],
        projects: [...t.projects],
        sites: [...t.sites],
      }))
      .sort((a, b) => a.code.localeCompare(b.code, "zh-CN")),
  };
}

// Sum each plan's already rounded demand, including repeated BOM lines.
export function packagingByProduct(details, catalog) {
  const groups = new Map();
  for (const d of details) {
    const key = productKey(d.project, d.sku || d.product_name, d.customer_code);
    if (!groups.has(key)) {
      const name = d.product_name && d.product_name !== d.sku
        ? d.product_name : catalog?.byKey.get(key)?.product_name || d.sku;
      groups.set(key, { project: d.project, sku: d.sku, customer: d.customer_code, name, need: 0 });
    }
    const group = groups.get(key);
    group.need = round4(group.need + d.need);
  }
  return [...groups.values()];
}

// Scope the input to one product BOM (or one plan's computed details).
export function duplicateComponents(lines) {
  const grouped = new Map();
  for (const line of lines) {
    const code = (line.component_sku || "").trim().toUpperCase();
    if (!code || !(line.numerator > 0)) continue;
    if (!grouped.has(code)) grouped.set(code, []);
    grouped.get(code).push(line);
  }
  const result = new Map();
  for (const [code, entries] of grouped) {
    if (entries.length < 2) continue;
    const rates = entries.map(r => r.numerator / r.denominator);
    const units = new Set(entries.map(r => (r.unit || "").trim().toUpperCase()));
    const label = units.size > 1 ? "单位不同"
      : new Set(rates.map(n => n.toPrecision(12))).size > 1 ? "用量不同" : "用量相同";
    result.set(code, { code, entries, label });
  }
  return result;
}

export function productKey(project, sku, customerCode = "") {
  return JSON.stringify([
    String(project || "").trim(),
    String(customerCode || "").trim(),
    String(sku || "").trim(),
  ]);
}

/**
 * Group flat product_bom rows into a project -> products catalog for
 * production plan selection and unified BOM requirement calculation.
 * Preserves duplicate component lines (e.g. multiple wire cut lengths).
 */
export function buildProductBomCatalog(rows = []) {
  const projectSet = new Set();
  const productMap = new Map();

  for (const raw of rows) {
    const r = normalizeProductBomDbRow(raw);
    if (!r.project || !r.sku) continue;
    projectSet.add(r.project);
    const k = productKey(r.project, r.sku, r.customer_code);
    let entry = productMap.get(k);
    if (!entry) {
      entry = {
        key: k,
        id: k,
        project: r.project,
        customer_code: r.customer_code || "",
        customer: r.customer_code || "",
        sku: r.sku,
        product_name: r.product_name || r.sku,
        name: r.product_name || r.sku,
        site: r.site || "",
        lines: [],
        bom: [],
      };
      productMap.set(k, entry);
    } else {
      if (!entry.site && r.site) entry.site = r.site;
      if (!entry.product_name && r.product_name) {
        entry.product_name = r.product_name;
        entry.name = r.product_name;
      }
    }
    entry.lines.push(r);
    if (r.component_sku && r.numerator > 0) {
      entry.bom.push({
        id: r.id,
        seq: r.seq,
        sku: r.component_sku,
        code: r.component_sku,
        name: r.component_name || r.component_sku,
        spec: r.spec,
        material_attr: r.material_attr,
        unit: r.unit,
        numerator: r.numerator,
        denominator: r.denominator,
        rate: r.numerator / r.denominator,
        note: r.note,
        rule: inferBomRule(r),
      });
    }
  }

  const projects = [...projectSet].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
  const products = [...productMap.values()].sort(
    (a, b) =>
      a.project.localeCompare(b, "zh-CN") ||
      a.product_name.localeCompare(b.product_name, "zh-CN") ||
      a.sku.localeCompare(b.sku, "zh-CN") ||
      a.customer_code.localeCompare(b.customer_code, "zh-CN"),
  );
  const byProject = new Map();
  for (const p of products) {
    p.duplicates = duplicateComponents(p.lines);
    const list = byProject.get(p.project) || [];
    list.push(p);
    byProject.set(p.project, list);
  }
  return { projects, products, byProject, byKey: productMap };
}

/**
 * Calculate aggregated material needs across multiple planned products.
 * Supports duplicate component lines per product (sums their individual needs).
 */
export function calculateUnifiedBom(catalog, plans = []) {
  const details = [];
  const totals = new Map();

  for (const [idx, plan] of plans.entries()) {
    const product = catalog.byKey.get(plan.key || plan.id);
    if (!product) throw Error(`第 ${idx + 1} 项：请选择有效的项目和产品`);
    const qty = Number(plan.qty);
    if (!Number.isSafeInteger(qty) || qty < 0)
      throw Error(`第 ${idx + 1} 项：计划数量须为非负整数`);
    if (qty === 0) continue;

    for (const line of product.bom) {
      const calc = computeBomLineNeed(line, qty);
      details.push({
        project: product.project,
        customer_code: product.customer_code,
        sku: product.sku,
        product_name: product.product_name,
        planQty: qty,
        seq: line.seq,
        component_sku: line.sku,
        component_name: line.name,
        spec: line.spec,
        unit: line.unit,
        numerator: line.numerator,
        denominator: line.denominator,
        ...calc,
      });
      if (calc.need <= 0) continue;
      const key = line.sku.toUpperCase();
      let agg = totals.get(key);
      if (!agg) {
        agg = {
          code: line.sku,
          name: line.name,
          spec: line.spec,
          unit: line.unit,
          need: 0,
          projects: new Set(),
          lines: 0,
        };
        totals.set(key, agg);
      }
      agg.need = round4(agg.need + calc.need);
      agg.projects.add(product.project);
      agg.lines += 1;
    }
  }

  return {
    details,
    totals: [...totals.values()]
      .map((t) => ({ ...t, projects: [...t.projects] }))
      .sort((a, b) => a.code.localeCompare(b.code, "zh-CN")),
  };
}

export function sampleProductBom() {
  const updated_at = "2026-12-26 09:00:00";
  const updated_by = "演示管理员";
  const defs = [
    [1, "X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "一厂 · 主仓", "MD-3107", "发光模组", "", "外购", "Pcs", 1, 1],
    [2, "X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "一厂 · 主仓", "CN-3108", "12PIN 连接器", "", "外购", "Pcs", 1, 1],
    [3, "X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "一厂 · 主仓", "EX11-23XX102-01", "外箱990×460×280", "", "外购", "Pcs", 1, 72],
    [4, "X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "一厂 · 主仓", "GA05-26XX012-01", "珍珠棉", "575×215×20", "外购", "Pcs", 4, 72],
    [1, "E3 车型", "OEM-60202", "AF-3102", "前门饰板灯 · 左", "二厂 · 主仓", "MD-3107", "发光模组", "", "外购", "Pcs", 1, 1],
    [1, "T9 SUV", "OEM-60203", "LS-3103", "仪表板导光条", "一厂 · 主仓", "PM-3110", "导光材料", "", "外购", "Pcs", 1, 1],
    [1, "L5 轿跑", "OEM-60204", "WH-3104", "车门线束总成", "二厂 · 主仓", "EX03-23XX001-01", "电线（红-原料）", "FLRY0.35-B", "外购", "M", 0.252, 1],
    [2, "L5 轿跑", "OEM-60204", "WH-3104", "车门线束总成", "二厂 · 主仓", "EX03-23XX001-01", "电线（红-原料）", "FLRY0.35-B", "外购", "M", 0.122, 1],
    [1, "H7 纯电", "OEM-60205", "LS-3105", "顶棚阅读灯", "一厂 · 主仓", "LD-3109", "RGB 灯珠", "", "外购", "Pcs", 2, 1],
    [1, "X1 平台", "OEM-60206", "AF-3106", "中控氛围灯", "二厂 · 主仓", "MD-3107", "发光模组", "", "外购", "Pcs", 1, 1],
  ];
  return defs.map(
    (
      [
        seq,
        project,
        customer_code,
        sku,
        product_name,
        site,
        component_sku,
        component_name,
        spec,
        material_attr,
        unit,
        numerator,
        denominator,
      ],
      idx,
    ) => ({
      id: idx + 1,
      seq,
      project,
      customer_code,
      sku,
      product_name,
      site,
      component_sku,
      component_name,
      spec,
      material_attr,
      unit,
      numerator,
      denominator,
      qty_per_unit: round4(numerator / denominator),
      note: "",
      updated_at,
      updated_by,
    }),
  );
}
