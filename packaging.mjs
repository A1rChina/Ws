export const columns =
  "项目名称 客户编码 内部编码 产品名称 包装编码 包装名称 包装类别 包装规格 单箱包装数量 使用数量".split(
    " ",
  );
export const methods = ["整箱配套发料", "单件用量折算"];
export function packagingCatalog(sheet) {
  if (
    !Array.isArray(sheet) ||
    !Array.isArray(sheet[0]) ||
    columns.some((name, i) => sheet[0][i] !== name)
  )
    throw Error("Sheet1 的 A 至 J 列应依次为 " + columns.join("、"));
  const products = new Map(),
    projects = new Set(),
    codes = new Set(),
    warnings = [];
  sheet.slice(1).forEach((row, index) => {
    const line = index + 2;
    if (!Array.isArray(row)) throw Error("第 " + line + " 行格式错误");
    if (row.every((v) => v == null || v === "")) return;
    const [project, customer, sku, name, code, title, kind, spec] = columns
      .slice(0, 8)
      .map((_, i) => {
        const v = row[i] ?? "";
        if (typeof v !== "string" && typeof v !== "number")
          throw Error("第 " + line + " 行格式错误");
        return String(v).trim();
      });
    const [capacity, usage] = row.slice(8);
    if (
      !project ||
      !name ||
      !sku ||
      !customer ||
      !code ||
      !title ||
      !Number.isFinite(capacity) ||
      capacity <= 0 ||
      !Number.isFinite(usage) ||
      usage < 0
    )
      throw Error(
        "Sheet1 第 " +
          line +
          " 行请核对项目、名称、编码、单箱容量（正数）和使用数量（非负数）",
      );
    const id = JSON.stringify([project, customer, sku]);
    if (!products.has(id))
      products.set(id, {
        id,
        project,
        customer,
        sku,
        name,
        parts: new Map(),
        errors: [],
      });
    const p = products.get(id);
    if (p.name.replace(/\s/g, "") !== name.replace(/\s/g, ""))
      throw Error("第 " + line + " 行同一产品方案名称不一致");
    const key = code.toUpperCase();
    if (p.parts.has(key)) {
      const msg =
        project +
        " · " +
        sku +
        " · " +
        code +
        " 在第 " +
        p.parts.get(key).line +
        "、" +
        line +
        " 行重复";
      warnings.push(msg);
      p.errors.push(msg);
    } else p.parts.set(key, { line, code, title, kind, spec, capacity, usage });
    projects.add(project);
    codes.add(key);
  });
  if (!products.size) throw Error("Sheet1 没有包装数据");
  return {
    products,
    projects: [...projects].sort(),
    warnings,
    count: codes.size,
  };
}

export function calculatePackaging(catalog, plans, method) {
  if (!methods.includes(method)) throw Error("请选择计算方式");
  const seen = new Set(),
    details = [],
    totals = new Map();
  for (const [i, { id, qty }] of plans.entries()) {
    const p = catalog.products.get(id),
      prefix = "第 " + (i + 1) + " 项：";
    if (!p) throw Error(prefix + "请选择项目和产品");
    if (seen.has(id)) throw Error(prefix + "产品重复，请合并计划数量");
    seen.add(id);
    if (!Number.isSafeInteger(qty) || qty < 0)
      throw Error(prefix + "计划数量须为非负整数");
    if (p.errors.length) throw Error(prefix + p.errors.join("；"));
    for (const part of p.parts.values()) {
      const { code, capacity, usage } = part,
        boxes = Math.ceil(qty / capacity),
        theoretical = (qty * usage) / capacity;
      const need = Math.ceil(
        method === methods[0] ? boxes * usage : theoretical,
      );
      if (!Number.isSafeInteger(need) || !Number.isSafeInteger(boxes))
        throw Error(prefix + "计算超出安全范围");
      details.push({
        ...part,
        project: p.project,
        name: p.name,
        customer: p.customer,
        sku: p.sku,
        qty,
        boxes,
        theoretical,
        need,
        rate: usage / capacity,
      });
      if (!need) continue;
      const key = code.toUpperCase();
      if (!totals.has(key))
        totals.set(key, { ...part, projects: new Set(), need: 0 });
      const total = totals.get(key);
      total.need += need;
      if (!Number.isSafeInteger(total.need)) throw Error("合计超出安全范围");
      total.projects.add(p.project);
    }
  }
  return { details, totals: [...totals.values()] };
}

export function workbookPlans(catalog, rows) {
  const plans = [];
  for (const [i, row] of rows.slice(8, 58).entries()) {
    const [project, , label, qty] = row;
    if ([project, label, qty].every((v) => v == null || v === "")) continue;
    const matches = [...catalog.products.values()].filter(
      (p) =>
        p.project === String(project).trim() &&
        (label === p.name ||
          label === p.name + " | " + p.customer + " / " + p.sku),
    );
    if (matches.length !== 1)
      throw Error(
        "多产品合并发料第 " + (i + 9) + " 行无法唯一匹配，请核对项目和产品编码",
      );
    plans.push({ id: matches[0].id, project: matches[0].project, qty });
  }
  if (!plans.length) throw Error("未找到第 9 至 58 行的计划");
  return plans;
}
