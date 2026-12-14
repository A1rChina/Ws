const fields = [
  "物料编码",
  "物料名称",
  "规格型号",
  "仓库名称",
  "批号",
  "库存主单位",
  "库存量(主单位)",
  "可用量(主单位)",
  "库存状态",
  "库存组织",
  "货主类型",
  "货主编码",
  "货主名称",
];
const scale = 10000;
function units(n) {
  const v = Math.round(n * scale);
  if (
    typeof n !== "number" ||
    n < 0 ||
    !Number.isSafeInteger(v) ||
    Math.abs(n * scale - v) > 0.00001
  )
    throw Error("数量应为非负数，最多四位小数");
  return v;
}
function label(v, optional = false) {
  if (optional && v == null) return "";
  if (
    typeof v !== "string" ||
    (!optional && !v.trim()) ||
    v.length > (optional ? 500 : 80)
  )
    throw Error("请检查编码、名称、单位、组织及货主字段");
  return v.trim();
}
export function exportTime(filename) {
  const t = /^即时库存_(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(filename);
  return t
    ? t[1] + "-" + t[2] + "-" + t[3] + "T" + t[4] + ":" + t[5] + ":" + t[6]
    : "";
}
export function instantPreview(s, { sheet, asOf, warehouse = "" }, role) {
  if (!Number.isSafeInteger(asOf) || asOf <= 0 || asOf > Date.now())
    throw Error("请核对快照时间，不能晚于当前时间");
  if (
    !Array.isArray(sheet) ||
    !Array.isArray(sheet[0]) ||
    sheet.length < 2 ||
    sheet.length > 5002
  )
    throw Error("请导入 1–5000 行即时库存明细");
  const header = sheet[0].map((v) =>
    String(v).trim().replaceAll("（", "(").replaceAll("）", ")"),
  );
  const cols = fields.map((f) => {
    const j = header.indexOf(f);
    if (j < 0 || header.lastIndexOf(f) !== j)
      throw Error("请检查金蝶即时库存列 " + f);
    return j;
  });
  const groups = new Map(),
    organizations = new Map(),
    index = new Map();
  for (const i of s.items) {
    index.set(JSON.stringify([i.site, i.sku]), i);
    if (i.org) organizations.set(i.site, i.org);
  }
  let count = 0,
    total = 0,
    free = 0,
    summary = false,
    waste = 0,
    customers = 0;
  for (let n = 1; n < sheet.length; n++) {
    try {
      const row = sheet[n];
      if (!Array.isArray(row)) throw Error("明细格式错误");
      const [
        code,
        title,
        spec,
        wh,
        batch,
        u,
        qty,
        avail,
        status,
        organization,
        kind,
        owner,
        ownerName,
      ] = cols.map((j) => row[j]);
      const a = units(qty),
        b = units(avail);
      if (code === "合计" && !wh && !title && n === sheet.length - 1) {
        if (a !== total || b !== free) throw Error("明细与合计数量不一致");
        summary = true;
        continue;
      }
      if (b > a) throw Error("可用量大于库存量");
      total += a;
      free += b;
      const site = label(wh),
        sku = label(code),
        name = label(title),
        unit = label(u),
        org = label(organization);
      if (warehouse && site !== warehouse) continue;
      if (organizations.has(site) && organizations.get(site) !== org)
        throw Error("不同库存组织存在同名仓库 " + site);
      organizations.set(site, org);
      const k = JSON.stringify([site, sku]),
        current = index.get(k);
      if (!current && role !== "管理员")
        throw Error("首次建档需管理员导入 " + sku);
      const group = groups.get(k) ?? {
        current,
        site,
        sku,
        name,
        unit,
        org,
        stock: 0,
        available: 0,
        lots: [],
      };
      for (const item of [current, group]) {
        if (item && (item.name !== name || (item.unit && item.unit !== unit)))
          throw Error("同仓编码名称或单位冲突 " + sku);
      }
      group.stock += a;
      group.available += b;
      group.lots.push({
        batch: label(batch, true),
        spec: label(spec, true),
        status: label(status),
        kind: label(kind),
        owner: label(owner),
        ownerName: label(ownerName),
        stock: a / scale,
        available: b / scale,
      });
      groups.set(k, group);
      count++;
      if (status === "废品") waste++;
      if (kind === "客户") customers++;
    } catch (e) {
      throw Error("第 " + (n + 1) + " 行：" + e.message);
    }
  }
  if (!count) throw Error("当前仓库没有明细，请检查仓库筛选");
  const rows = [...groups.values()];
  for (const g of rows) {
    const old = g.current?.erp;
    if (!Number.isSafeInteger(g.stock) || !Number.isSafeInteger(g.available))
      throw Error("数量超出范围");
    g.stock /= scale;
    g.available /= scale;
    g.erp = {
      source: "Excel",
      asOf,
      stock: g.stock,
      available: g.available,
      lots: g.lots,
    };
    if (
      old &&
      (old.asOf > asOf ||
        (old.asOf === asOf && JSON.stringify(old) !== JSON.stringify(g.erp)))
    )
      throw Error("存在更新或同一时间冲突的快照 " + g.site + " / " + g.sku);
    g.changed = old?.asOf !== asOf;
  }
  return {
    rows,
    count,
    summary,
    waste,
    customers,
    sites: new Set(rows.map((g) => g.site)).size,
  };
}
export function importInstant(s, a, user) {
  const { rows, count } = instantPreview(s, a, user.role);
  const changes = rows.filter((g) => g.changed);
  if (!changes.length) return s;
  for (const { current, site, sku, name, unit, org, erp } of changes) {
    if (current) Object.assign(current, { unit, org, erp });
    else
      s.items.push({
        site,
        sku,
        name,
        unit,
        org,
        erp,
        stock: 0,
        verified: false,
        lead: 0,
        bom: [],
      });
  }
  s.version++;
  s.logs.unshift({
    type: "instant",
    time: new Date().toISOString(),
    user: user.name,
    ref: new Date(a.asOf).toISOString(),
    qty: changes.length,
    note:
      "金蝶 Excel 明细 " +
      count +
      " 行，新增待核实档案 " +
      changes.filter((g) => !g.current).length +
      " 项",
  });
  return s;
}
