import Papa from "papaparse";

export const demandCols = [
  "需求编号",
  "类型",
  "客户",
  "客户基地",
  "客户件号",
  "数量",
  "原始期间",
  "收货点",
  "PO行",
  "负责人",
  "操作",
];

const legacyDemandCols = [
  "需求编号",
  "类型",
  "客户",
  "客户件号",
  "数量",
  "日期",
  "负责人",
];

export const demandTemplate = (samplePeriod = "2027-01-15") =>
  "\uFEFF" +
  Papa.unparse([
    demandCols,
    [
      "PO-001-01",
      "正式订单",
      "示例客户",
      "示例基地",
      "OEM001",
      200,
      samplePeriod,
      "主机厂总装仓",
      "PO-001-01",
      "李明",
      "更新",
    ],
  ]) +
  "\r\n";

export function parseDemandCsv(text) {
  const parsed = Papa.parse(text, {
    skipEmptyLines: "greedy",
    delimiter: ",",
  });
  if (parsed.errors.length || !parsed.data.length)
    throw Error("CSV 格式无效，请按需求模板填写");
  const header = parsed.data.shift().map((h) => String(h ?? "").trim());
  const isNew = JSON.stringify(header) === JSON.stringify(demandCols);
  const isLegacy = JSON.stringify(header) === JSON.stringify(legacyDemandCols);
  if (!isNew && !isLegacy)
    throw Error("表头不匹配，请下载最新需求 CSV 模板后重试");

  return parsed.data.map((cells, index) => {
    const expectedLen = isNew ? demandCols.length : legacyDemandCols.length;
    if (cells.length !== expectedLen)
      throw Error("第 " + (index + 2) + " 行列数不正确");
    if (isLegacy) {
      const [id, kind, customer, part, n, period, owner] = cells;
      const qtyStr = String(n ?? "").trim();
      if (!/^\d+$/.test(qtyStr))
        throw Error("第 " + (index + 2) + " 行数量须为非负整数");
      return {
        id: String(id ?? "").trim(),
        kind: String(kind ?? "").trim(),
        customer: String(customer ?? "").trim(),
        customerSite: "",
        part: String(part ?? "").trim(),
        qty: Number(qtyStr),
        rawPeriod: String(period ?? "").trim(),
        dest: "",
        poLine: "",
        owner: String(owner ?? "").trim(),
        op: "",
      };
    }
    const [
      id,
      kind,
      customer,
      customerSite,
      part,
      n,
      rawPeriod,
      dest,
      poLine,
      owner,
      op,
    ] = cells;
    const opStr = String(op ?? "").trim();
    const qtyStr = String(n ?? "").trim();
    if (opStr !== "取消" && !/^\d+$/.test(qtyStr))
      throw Error("第 " + (index + 2) + " 行数量须为非负整数");
    return {
      id: String(id ?? "").trim(),
      kind: String(kind ?? "").trim(),
      customer: String(customer ?? "").trim(),
      customerSite: String(customerSite ?? "").trim(),
      part: String(part ?? "").trim(),
      qty: opStr === "取消" ? 0 : Number(qtyStr),
      rawPeriod: String(rawPeriod ?? "").trim(),
      dest: String(dest ?? "").trim(),
      poLine: String(poLine ?? "").trim(),
      owner: String(owner ?? "").trim(),
      op: opStr,
    };
  });
}
