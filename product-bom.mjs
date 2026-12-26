export const PRODUCT_BOM_COLUMNS = [
  { key: "project", label: "项目名称", required: true },
  { key: "product_name", label: "产品名称", required: true },
  { key: "sku", label: "内部编码", required: true },
  { key: "customer_code", label: "客户件号", required: false },
  { key: "site", label: "默认仓库", required: false },
  { key: "component_sku", label: "子件编码", required: false },
  { key: "component_name", label: "子件名称", required: false },
  { key: "qty_per_unit", label: "单件用量", required: false, numeric: true },
  { key: "unit", label: "单位", required: false },
  { key: "note", label: "备注", required: false },
];

const cleanText = (v, max = 120) => {
  if (v == null) return "";
  if (typeof v !== "string" && typeof v !== "number")
    throw Error("文本字段格式无效");
  return String(v).trim().slice(0, max);
};

export function normalizeProductBomRow(input = {}) {
  const project = cleanText(input.project, 80);
  const customer_code = cleanText(input.customer_code, 80);
  const sku = cleanText(input.sku, 80);
  const product_name = cleanText(input.product_name, 120);
  const site = cleanText(input.site, 80);
  const component_sku = cleanText(input.component_sku, 80);
  const component_name = cleanText(input.component_name, 120);
  const unit = cleanText(input.unit, 20);
  const note = cleanText(input.note, 200);

  const rawQty = input.qty_per_unit;
  const qty_per_unit =
    rawQty === "" || rawQty == null ? 0 : Number(rawQty);

  if (!project) throw Error("请填写项目名称");
  if (!product_name) throw Error("请填写产品名称");
  if (!sku) throw Error("请填写产品内部编码");
  if (!Number.isFinite(qty_per_unit) || qty_per_unit < 0 || qty_per_unit > 1e8)
    throw Error("单件用量须为 0 或大于 0 的数字");
  if (!component_sku && qty_per_unit > 0)
    throw Error("填写单件用量时请同时填写子件编码");
  if (component_sku && qty_per_unit <= 0)
    throw Error("填写子件编码时单件用量须大于 0");
  if (component_sku && component_sku.toUpperCase() === sku.toUpperCase())
    throw Error("子件编码不能引用产品自身");

  return {
    project,
    customer_code,
    sku,
    product_name,
    site,
    component_sku,
    component_name: component_sku ? component_name || component_sku : "",
    qty_per_unit,
    unit,
    note,
  };
}

export function normalizeProductBomDbRow(row) {
  return {
    id: row.id,
    project: String(row.project ?? "").trim(),
    customer_code: String(row.customer_code ?? "").trim(),
    sku: String(row.sku ?? "").trim(),
    product_name: String(row.product_name ?? "").trim(),
    site: String(row.site ?? "").trim(),
    component_sku: String(row.component_sku ?? "").trim(),
    component_name: String(row.component_name ?? "").trim(),
    qty_per_unit: Number(row.qty_per_unit) || 0,
    unit: String(row.unit ?? "").trim(),
    note: String(row.note ?? "").trim(),
    updated_at: String(row.updated_at ?? ""),
    updated_by: String(row.updated_by ?? ""),
  };
}

export function productKey(project, sku) {
  return JSON.stringify([String(project || "").trim(), String(sku || "").trim()]);
}

/**
 * Group flat product_bom rows into a project -> products catalog for
 * production plan selection and single-level BOM lookup.
 */
export function buildProductBomCatalog(rows = []) {
  const projectSet = new Set();
  const productMap = new Map();

  for (const raw of rows) {
    const r = normalizeProductBomDbRow(raw);
    if (!r.project || !r.sku) continue;
    projectSet.add(r.project);
    const k = productKey(r.project, r.sku);
    let entry = productMap.get(k);
    if (!entry) {
      entry = {
        key: k,
        project: r.project,
        sku: r.sku,
        product_name: r.product_name || r.sku,
        customer_code: r.customer_code || "",
        site: r.site || "",
        bom: [],
      };
      productMap.set(k, entry);
    } else {
      if (!entry.customer_code && r.customer_code)
        entry.customer_code = r.customer_code;
      if (!entry.site && r.site) entry.site = r.site;
      if (!entry.product_name && r.product_name)
        entry.product_name = r.product_name;
    }
    if (r.component_sku && r.qty_per_unit > 0) {
      entry.bom.push({
        id: r.id,
        sku: r.component_sku,
        name: r.component_name || r.component_sku,
        rate: r.qty_per_unit,
        unit: r.unit,
        note: r.note,
      });
    }
  }

  const projects = [...projectSet].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
  const products = [...productMap.values()].sort(
    (a, b) =>
      a.project.localeCompare(b.project, "zh-CN") ||
      a.product_name.localeCompare(b.product_name, "zh-CN") ||
      a.sku.localeCompare(b.sku, "zh-CN"),
  );
  const byProject = new Map();
  for (const p of products) {
    const list = byProject.get(p.project) || [];
    list.push(p);
    byProject.set(p.project, list);
  }
  return { projects, products, byProject, byKey: productMap };
}

export function sampleProductBom() {
  const updated_at = "2026-12-20 09:00:00";
  const updated_by = "演示管理员";
  const defs = [
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "一厂 · 主仓", "MD-3107", "发光模组", 1, "件"],
    ["X1 平台", "OEM-60201", "AF-3101", "星环氛围灯总成", "一厂 · 主仓", "CN-3108", "12PIN 连接器", 1, "个"],
    ["E3 车型", "OEM-60202", "AF-3102", "前门饰板灯 · 左", "二厂 · 主仓", "MD-3107", "发光模组", 1, "件"],
    ["T9 SUV", "OEM-60203", "LS-3103", "仪表板导光条", "一厂 · 主仓", "PM-3110", "导光材料", 1, "套"],
    ["L5 轿跑", "OEM-60204", "WH-3104", "车门线束总成", "二厂 · 主仓", "CN-3108", "12PIN 连接器", 1, "个"],
    ["H7 纯电", "OEM-60205", "LS-3105", "顶棚阅读灯", "一厂 · 主仓", "LD-3109", "RGB 灯珠", 2, "颗"],
    ["X1 平台", "OEM-60206", "AF-3106", "中控氛围灯", "二厂 · 主仓", "MD-3107", "发光模组", 1, "件"],
  ];
  return defs.map(
    (
      [
        project,
        customer_code,
        sku,
        product_name,
        site,
        component_sku,
        component_name,
        qty_per_unit,
        unit,
      ],
      idx,
    ) => ({
      id: idx + 1,
      project,
      customer_code,
      sku,
      product_name,
      site,
      component_sku,
      component_name,
      qty_per_unit,
      unit,
      note: "",
      updated_at,
      updated_by,
    }),
  );
}
