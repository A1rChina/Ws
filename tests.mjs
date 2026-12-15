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
      stock: sku === "X" ? 100 : 0,
      lead: 100,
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
test("旧档案的核实标记不影响成品、原料和交付分配", () => {
  const s = fixture();
  for (const item of s.items) item.verified = false;
  assert.deepEqual(
    analyze(s).plans.map((p) => p.ready),
    [40, 10],
  );
  const state = sample();
  const expected = analyze(state).batches.map((b) => b.ready);
  assert.ok(expected.some((n) => n > 0));
  for (const item of state.items) item.verified = false;
  assert.deepEqual(
    analyze(state).batches.map((b) => b.ready),
    expected,
  );
});
test("更新数量即时重算，其他仓库的库存不可用", () => {
  const s = fixture();
  s.items.push({ ...s.items[2], site: "二厂" });
  apply(s, {
    type: "count",
    site: "一厂",
    sku: "X",
    stock: 0,
    ref: "库存调整",
  });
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
