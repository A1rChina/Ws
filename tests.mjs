import test from "node:test";
import assert from "node:assert/strict";
import { analyze, apply, blank, day, sample } from "./domain.mjs";
function fixture() {
  const s = blank();
  for (const sku of ["A", "B", "X"]) {
    apply(s, {
      type: "item",
      site: "一厂",
      sku,
      name: sku,
      stock: 0,
      lead: 100,
    });
    apply(s, {
      type: "count",
      site: "一厂",
      sku,
      stock: sku === "X" ? 100 : 0,
      ref: "盘点",
    });
  }
  for (const sku of ["A", "B"]) {
    apply(s, { type: "bom", sku, site: "一厂", bom: [{ sku: "X", rate: 2 }] });
    apply(s, {
      type: "plan",
      sku,
      site: "一厂",
      qty: 40,
      due: day(),
      id: sku,
      owner: "张",
    });
  }
  return s;
}
test("共用件不得重复分配，部分完工扣料", () => {
  const s = fixture();
  assert.deepEqual(
    analyze(s).plans.map((p) => p.ready),
    [40, 10],
  );
  assert.throws(() =>
    apply(s, { type: "finish", id: "B", qty: 11, ref: "RK" }),
  );
  apply(s, { type: "finish", id: "A", qty: 12, ref: "RK" });
  assert.deepEqual(
    analyze(s).plans.map((p) => p.ready),
    [28, 10],
  );
  assert.equal(s.items[2].stock, 76);
});
test("未核实、跨仓库存不可用", () => {
  const s = fixture();
  s.items[2].verified = false;
  s.items.push({ ...s.items[2], verified: true, site: "二厂" });
  assert.equal(analyze(s).plans[0].ready, 0);
});
test("禁止循环用料", () => {
  assert.throws(
    () =>
      apply(fixture(), {
        type: "bom",
        sku: "X",
        site: "一厂",
        bom: [{ sku: "B", rate: 1 }],
      }),
    /循环/,
  );
});
test("预测不发运，PO分批不超量，发货与收货独立", () => {
  const s = fixture();
  const o = {
    id: "P",
    customer: "客户",
    part: "001",
    qty: 30,
    kind: "正式订单",
    period: day(),
    owner: "林",
  };
  apply(s, { type: "order", rows: [o, { ...o, id: "F", kind: "月度预测" }] });
  const b = {
    type: "batch",
    id: "D",
    po: "P",
    site: "一厂",
    sku: "A",
    when: day() + "T10:00",
    qty: 20,
    dest: "一号仓",
  };
  assert.throws(() => apply(s, { ...b, po: "F" }));
  apply(s, b);
  assert.throws(() => apply(s, { ...b, id: "D2" }));
  apply(s, { ...b, id: "D2", qty: 10 });
  apply(s, { type: "finish", id: "A", qty: 25, ref: "RK" });
  assert.deepEqual(
    analyze(s).batches.map((b) => b.ready),
    [20, 5],
  );
  apply(s, { type: "ship", id: "D", qty: 14, ref: "CK" });
  assert.throws(() =>
    apply(s, { type: "receive", id: "D", qty: 15, ref: "签收" }),
  );
  for (const qty of [6, 8])
    apply(s, { type: "receive", id: "D", qty, ref: "签收" });
  assert.equal(s.batches[0].received, 14);
  assert.equal(s.items[0].stock, 11);
});
test("只读岗位不可写，跟单不可更改库存", () => {
  for (const role of ["只读", "跟单"])
    assert.throws(
      () => apply(sample(), { type: "count" }, { name: "测试", role }),
      /权限/,
    );
});
test("拒绝重复编号和非法日期", () => {
  const s = fixture();
  for (const o of [
    { id: "A", due: day() },
    { id: "C", due: "2027-02-29" },
  ])
    assert.throws(() => apply(s, { ...s.plans[0], ...o, type: "plan" }));
});

import { pull } from "./kingdee.mjs";
import { recordInventory } from "./domain.mjs";
test("金蝶余额按仓匹配，保留试算与核实状态，重复快照不入账", () => {
  const s = sample(),
    before = structuredClone(s),
    asOf = Date.now() - 2000;
  const rows = s.items
    .filter((i) => i.sku === "AF-3101")
    .map(({ site, sku }, stock) => ({ site, sku, stock }));
  const a = { type: "inventory", rows, asOf, source: "API" };
  assert.throws(() => apply(s, a, { role: "计划" }), /权限/);
  apply(s, a, { role: "仓库", name: "仓管" });
  assert.deepEqual(
    s.items.filter((i) => i.erp).map((i) => i.erp.stock),
    [0, 1, 2],
  );
  assert.deepEqual(analyze(s).available, analyze(before).available);
  assert.deepEqual(
    s.items.map(({ erp, ...i }) => i),
    before.items,
  );
  assert.equal(s.items[0].erp.source, "CSV");
  const saved = structuredClone(s);
  apply(s, a);
  assert.deepEqual(s, saved);
  assert.throws(() => apply(s, { ...a, asOf: asOf - 1 }), /过旧/);
  assert.throws(
    () => apply(s, { ...a, rows: [{ ...rows[0], stock: 9 }] }),
    /冲突/,
  );
  recordInventory(
    s,
    { rows: [{ ...rows[0], stock: 20 }], asOf: asOf + 1 },
    "API",
    "定时同步",
  );
  assert.equal(s.items[0].erp.stock, 20);
  assert.equal(s.items[0].erp.source, "API");
});
test("金蝶快照整批校验", () => {
  const s = sample(),
    before = structuredClone(s),
    row = { site: s.items[0].site, sku: s.items[0].sku, stock: 10 };
  for (const bad of [
    row,
    { ...row, site: "未知仓库" },
    ...[-1, 0.2, null, ""].map((stock) => ({
      ...row,
      sku: s.items[1].sku,
      stock,
    })),
  ]) {
    assert.throws(() =>
      apply(s, { type: "inventory", asOf: Date.now(), rows: [row, bad] }),
    );
    assert.deepEqual(s, before);
  }
});
test("未配置或演示环境不请求网关，启用后只读拉取", async () => {
  const env = {
    USERS: "[]",
    KINGDEE_SYNC: "yes",
    KINGDEE_URL: "https://example.com",
    KINGDEE_TOKEN: "test",
  };
  for (const e of [{}, { ...env, DEMO: "yes" }, { ...env, KINGDEE_TOKEN: "" }])
    await pull(e, () => assert.fail());
  await assert.rejects(
    pull({ ...env, KINGDEE_URL: "http://example.com" }, () => assert.fail()),
    /HTTPS/,
  );
  const snapshot = { asOf: Date.now(), rows: [] };
  assert.deepEqual(
    await pull(env, (url, opts) => {
      assert.equal(opts.headers.Authorization, "Bearer test");
      assert.equal(opts.redirect, "error");
      return Response.json(snapshot);
    }),
    snapshot,
  );
  await assert.rejects(
    pull(env, () => new Response(null, { status: 401 })),
    /失败/,
  );
});

import { parseStock, stockTemplate } from "./stock-csv.mjs";
test("库存模板可导入、核实并更新原数量，保留 BOM 和金蝶快照", () => {
  const s = blank(),
    rows = parseStock(stockTemplate),
    a = { type: "importStock", rows, verified: false, ref: "盘点单 01" };
  apply(s, a, { role: "技术", name: "技术" });
  assert.equal(s.items[0].verified, false);
  assert.equal([...analyze(s).available.values()][0], 0);
  const b = { ...a, verified: true };
  apply(s, b, { role: "仓库", name: "张三" });
  assert.equal([...analyze(s).available.values()][0], 520);
  apply(s, b);
  assert.equal(s.version, 2);
  const t = sample(),
    original = structuredClone(t.items[0]);
  t.items[0].erp = { stock: 33 };
  apply(t, {
    ...b,
    rows: [
      { ...rows[0], stock: 0 },
      { ...rows[0], site: "新仓" },
    ],
  });
  assert.deepEqual(t.items[0], { ...original, stock: 0, erp: { stock: 33 } });
  assert.equal(t.items.at(-1).stock, 520);
  assert.equal(t.logs[0].changes[0].before, 520);
});
test("库存导入拒绝越权、同仓重复、错名和非法数量，整批不写入", () => {
  const s = sample(),
    before = structuredClone(s),
    [row] = parseStock(stockTemplate);
  const a = {
    type: "importStock",
    rows: [{ ...row, site: "新仓" }],
    verified: true,
    ref: "盘点",
  };
  for (const role of ["只读", "技术", "仓库", "计划"])
    assert.throws(() => apply(s, a, { role }));
  for (const bad of [
    a.rows[0],
    { ...row, name: "错名" },
    { ...row, stock: -2 },
    { ...row, stock: 1.2 },
  ])
    assert.throws(() => apply(s, { ...a, rows: [...a.rows, bad] }), /第 3 行/);
  assert.throws(() => apply(s, { ...a, verified: false, rows: [row] }));
  assert.deepEqual(s, before);
  assert.throws(() => parseStock(stockTemplate, "其他仓库"));
  assert.throws(() => parseStock(stockTemplate.replace("520", "")));
  assert.equal(
    parseStock(stockTemplate.replace("AF-3101", "0001"))[0].sku,
    "0001",
  );
});

import { exportTime, instantPreview } from "./instant.mjs";
const head =
  "物料编码 物料名称 规格型号 仓库名称 批号 库存主单位 库存量(主单位) 可用量(主单位) 库存状态 库存组织 货主类型 货主编码 货主名称".split(
    " ",
  );
const line = [
  "001",
  "线",
  "蓝",
  "一仓",
  "A",
  "米",
  0.1,
  0.08,
  "可用",
  "一厂",
  "业务组织",
  "01",
  "一厂",
];
const instant = {
  type: "instant",
  asOf: Date.now() - 1000,
  sheet: [
    head,
    line,
    [
      ...line.slice(0, 4),
      "B",
      "米",
      0.2001,
      0.2,
      "废品",
      "一厂",
      "客户",
      "02",
      "二厂",
    ],
    ["合计", null, null, null, null, null, 0.3001, 0.28],
  ],
};
test("金蝶 Excel 核对合计、精确汇总批次，保留废品和客户货主，重复快照幂等", () => {
  assert.equal(
    exportTime("即时库存_2026121421301489_101895.xlsx"),
    "2026-12-14T21:30:14",
  );
  const s = blank();
  const p = instantPreview(s, instant, "管理员");
  assert.deepEqual([p.summary, p.count, p.waste, p.customers], [true, 2, 1, 1]);
  apply(s, instant);
  const [i] = s.items;
  assert.deepEqual(
    [
      i.sku,
      i.unit,
      i.verified,
      i.stock,
      i.erp.stock,
      i.erp.available,
      i.erp.lots.length,
    ],
    ["001", "米", false, 0, 0.3001, 0.28, 2],
  );
  apply(s, instant);
  assert.equal(s.version, 1);
  assert.throws(() => apply(s, { ...instant, asOf: instant.asOf - 1 }), /冲突/);
  apply(s, { type: "count", site: i.site, sku: i.sku, stock: 12, ref: "实物" });
  apply(
    s,
    { ...instant, asOf: instant.asOf + 1 },
    { role: "仓库", name: "测试" },
  );
  assert.equal(i.stock, 12);
  assert.equal(i.verified, true);
});
test("金蝶 Excel 错误合计、跨组织、单位冲突、越权均不写入", () => {
  const s = blank();
  for (const role of ["仓库", "技术", "只读"])
    assert.throws(() => apply(s, instant, { role }));
  for (const [index, v] of [
    [9, "二厂"],
    [5, "件"],
    [7, 0.3],
    [6, 0.12345],
  ]) {
    const r = line.with(index, v);
    assert.throws(() => apply(s, { ...instant, sheet: [head, line, r] }));
  }
  assert.throws(
    () => apply(s, { ...instant, sheet: [head, line, instant.sheet.at(-1)] }),
    /合计/,
  );
  assert.deepEqual(s, blank());
});
