import Papa from "papaparse";

const columns = ["工厂及仓库名称", "内部物料编码", "物料名称", "台账数量"];
export const stockTemplate =
  "\uFEFF" +
  Papa.unparse([columns, ["一厂 · 主仓", "AF-3101", "星环氛围灯总成", 520]]) +
  "\r\n";

export function parseStock(text, siteFilter = "") {
  const result = Papa.parse(text, { delimiter: ",", skipEmptyLines: true });
  if (
    result.errors.length ||
    JSON.stringify(result.data.shift()) !== JSON.stringify(columns)
  )
    throw Error("请使用库存模板，另存为 CSV UTF-8 文件");
  return result.data.map(([site, sku, name, n, ...extra], index) => {
    if (extra.length || !/^\d+$/.test(n?.trim() || ""))
      throw Error("第 " + (index + 2) + " 行必须有四列，数量须为非负整数");
    if (siteFilter && siteFilter !== site.trim())
      throw Error(
        "第 " + (index + 2) + " 行不在当前仓库，请切换到全部仓库再导入",
      );
    return { site, sku, name, stock: Number(n) };
  });
}
