import test from "node:test";
import assert from "node:assert/strict";
import {
  analyze,
  apply,
  blank,
  can,
  day,
  demandSources,
  monthKey,
  parsePeriod,
  sample,
} from "./domain.mjs";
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
  apply(s, {
    type: "order",
    rows: [o, { ...o, id: "F", kind: "月度预测", period: monthKey(1) }],
  });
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
test("只读和计划岗位不可更新库存", () => {
  for (const role of ["只读", "物料计划", "交付计划", "生产计划"])
    assert.throws(
      () => apply(sample(), { type: "count" }, { name: "测试", role }),
      /权限/,
    );
});
test("三个计划岗位的写权限相互独立", () => {
  const actions = {
    物料计划: ["lead"],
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
    生产计划: ["plan", "revise"],
  };
  for (const [role, allowed] of Object.entries(actions))
    for (const type of [
      ...Object.values(actions).flat(),
      "item",
      "bom",
      "count",
      "finish",
      "ship",
    ])
      assert.equal(can(role, type), allowed.includes(type));
  const s = fixture();
  const user = { name: "张", role: "物料计划" };
  const action = { type: "lead", site: "一厂", sku: "A", lead: 20 };
  apply(s, action, user);
  assert.equal(s.items[0].lead, 20);
  assert.throws(() => apply(s, { ...action, lead: -1 }, user));
  assert.throws(() => apply(s, action, { ...user, role: "生产计划" }), /权限/);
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
test("金蝶余额按仓匹配，保留试算台账，重复快照不入账", () => {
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
test("库存模板可导入并更新原数量，保留 BOM 和金蝶快照", () => {
  const s = blank(),
    rows = parseStock(stockTemplate),
    a = { type: "importStock", rows, updateExisting: false, ref: "盘点单 01" };
  apply(s, a, { role: "技术", name: "技术" });
  assert.equal([...analyze(s).available.values()][0], 520);
  const b = {
    ...a,
    updateExisting: true,
    rows: rows.map((r) => ({ ...r, stock: 400 })),
  };
  apply(s, b, { role: "仓库", name: "张三" });
  assert.equal([...analyze(s).available.values()][0], 400);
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
    updateExisting: true,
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
  assert.throws(() => apply(s, { ...a, updateExisting: false, rows: [row] }));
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
    [i.sku, i.unit, i.stock, i.erp.stock, i.erp.available, i.erp.lots.length],
    ["001", "米", 0, 0.3001, 0.28, 2],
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

import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync } from "node:fs";
import { passwordHash, validCredentials } from "./auth.mjs";

test("D1 登录、动态权限、会话撤销和过期", async (t) => {
  const old = { name: "旧用户", role: "计划", password: crypto.randomUUID() };
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "ws",
          bindings: { USERS: JSON.stringify([old]) },
          modules: [
            "worker.mjs",
            "pack-materials-db.mjs",
            "domain.mjs",
            "demand.mjs",
            "warehouse.mjs",
            "material-issues.mjs",
            "auth.mjs",
            "legacy.mjs",
            "instant.mjs",
            "packaging.mjs",
            "packaging-db.mjs",
            "product-bom.mjs",
            "product-bom-db.mjs",
            "kingdee.mjs",
          ].map((path) => ({
            type: "ESModule",
            path,
          })),
          compatibilityDate: "2026-06-01",
          d1Databases: ["DB"],
          durableObjects: { STORE: { className: "Ledger", useSQLite: true } },
        },
      ],
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const sql = readFileSync("migrations/0001_auth.sql", "utf8");
  for (const stmt of sql.trim().split(/;\s+(?=CREATE)/))
    await db.prepare(stmt).run();
  const credentials = { name: "测试", password: crypto.randomUUID() };
  const { salt, hash } = await passwordHash(credentials.password);
  await db
    .prepare(
      "INSERT INTO users(name, role, salt, password_hash) VALUES (?, '只读', ?, ?)",
    )
    .bind(credentials.name, salt, hash)
    .run();
  await db.prepare("UPDATE users SET role = '跟单'").run();
  await db
    .prepare(
      "INSERT INTO users(name,role,salt,password_hash,enabled) SELECT '旧计划','计划',salt,password_hash,0 FROM users",
    )
    .run();
  const migration = readFileSync("migrations/0002_planning_roles.sql", "utf8");
  await db.batch(
    migration
      .trim()
      .split(";")
      .filter((stmt) => stmt.trim())
      .map((stmt) => db.prepare(stmt)),
  );
  assert.equal(
    await db.prepare("SELECT role FROM users WHERE enabled=1").first("role"),
    "交付计划",
  );
  assert.equal(
    await db.prepare("SELECT role FROM users WHERE enabled=0").first("role"),
    "生产计划",
  );
  await assert.rejects(db.prepare("UPDATE users SET role='跟单'").run());
  await db.prepare("UPDATE users SET role='只读' WHERE enabled=1").run();
  const legacySql = readFileSync("migrations/0003_legacy.sql", "utf8").replace(
    /^--.*\n/,
    "",
  );
  for (const statement of legacySql
    .trim()
    .split(/;\s+(?=INSERT INTO|CREATE TRIGGER)/))
    await db.prepare(statement).run();
  const migration4 = readFileSync(
    "migrations/0004_admin_activation.sql",
    "utf8",
  );
  for (const statement of migration4.trim().split(/;\s+(?=INSERT INTO)/))
    await db.prepare(statement).run();
  assert.equal(
    await db
      .prepare(
        "SELECT role FROM users WHERE name='mar' AND activation_required=1",
      )
      .first("role"),
    "管理员",
  );
  let token = "";
  const request = (path = "", data) =>
    mf.dispatchFetch("http://localhost/api" + path, {
      method: data ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token },
      body: JSON.stringify(data),
    });
  const activate = {
    name: "mar",
    password: "654321",
    activationCode: crypto.randomUUID(),
    newPassword: crypto.randomUUID().slice(0, 9),
  };
  const testHash = await passwordHash(
    activate.activationCode + ":" + activate.password,
  );
  await db
    .prepare("UPDATE users SET salt=?, password_hash=? WHERE name='mar'")
    .bind(testHash.salt, testHash.hash)
    .run();
  assert.equal(
    (
      await request("/login", {
        ...activate,
        activationCode: crypto.randomUUID(),
      })
    ).status,
    401,
  );
  assert.equal(
    (await request("/login", { ...activate, newPassword: "12345678" })).status,
    401,
  );
  assert.equal(
    (
      await request("/login", {
        name: "mar",
        password: activate.activationCode + ":" + activate.password,
      })
    ).status,
    401,
  );
  const activated = await request("/login", activate);
  assert.equal(activated.status, 200);
  token = (await activated.json()).token;
  assert.deepEqual((await (await request()).json()).user, {
    name: "mar",
    role: "管理员",
  });
  assert.equal((await request("/login", activate)).status, 401);
  assert.equal(
    (await request("/login", { name: "mar", password: activate.newPassword }))
      .status,
    200,
  );
  token = "";
  const signIn = async () => {
    const response = await request("/login", credentials);
    assert.equal(response.status, 200);
    token = (await response.json()).token;
    assert.match(token, /^[a-f0-9]{64}$/);
  };
  assert.equal((await request()).status, 401);
  assert.equal(
    (await request("/login", { ...credentials, password: crypto.randomUUID() }))
      .status,
    401,
  );
  await signIn();
  assert.deepEqual((await (await request()).json()).user, {
    name: "测试",
    role: "只读",
  });
  const denied = await request("", {
    type: "count",
    version: 0,
    role: "管理员",
  });
  assert.match((await denied.json()).error, /权限/);
  const migration7 = readFileSync("migrations/0007_unified_bom.sql", "utf8")
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join(" ");
  await db.exec(migration7);
  const packReq = (sub = "", method = "GET", data) =>
    mf.dispatchFetch("http://localhost/api/packaging-bom" + sub, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  const sampleRow = {
    project: "甲",
    customer_code: "A",
    sku: "X",
    product_name: "左灯",
    component_sku: "P",
    component_name: "隔板",
    spec: "大",
    unit: "Pcs",
    denominator: 100,
    numerator: 8,
  };
  // 只读 role can list but cannot mutate.
  assert.equal((await packReq()).status, 200);
  assert.equal((await packReq("", "POST", sampleRow)).status, 403);
  await db.prepare("UPDATE users SET role = '技术'").run();
  const createdRes = await packReq("", "POST", sampleRow);
  assert.equal(createdRes.status, 201);
  const { row: created } = await createdRes.json();
  assert.equal(created.component_sku, "P");
  assert.equal(created.denominator, 100);
  assert.equal(created.numerator, 8);
  assert.equal(created.updated_by, "测试");
  // Update row.
  const updatedRes = await packReq("/" + created.id, "PUT", {
    ...sampleRow,
    numerator: 10,
  });
  assert.equal(updatedRes.status, 200);
  assert.equal((await updatedRes.json()).row.numerator, 10);
  // Create second row & verify filter + list.
  const created2Res = await packReq("", "POST", {
    ...sampleRow,
    project: "乙",
    customer_code: "B",
    sku: "Y",
    component_sku: "Q",
    component_name: "PE袋",
    denominator: 50,
    numerator: 50,
  });
  assert.equal(created2Res.status, 201);
  const { row: created2 } = await created2Res.json();
  const listed = await (await packReq()).json();
  assert.equal(listed.rows.length, 2);
  assert.equal(listed.summary.projects, 2);
  const filtered = await (await packReq("?project=" + encodeURIComponent("乙"))).json();
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0].component_sku, "Q");
  // Delete & batch-delete + 404 check.
  assert.equal((await packReq("/" + created.id, "DELETE")).status, 200);
  assert.equal((await packReq("/" + created.id, "DELETE")).status, 404);
  const batchRes = await packReq("/batch-delete", "POST", { ids: [created2.id] });
  assert.equal(batchRes.status, 200);
  assert.equal((await batchRes.json()).deleted, 1);
  assert.equal((await (await packReq()).json()).rows.length, 0);
  await db.prepare("UPDATE users SET role = '物料计划'").run();
  assert.equal((await packReq("", "POST", sampleRow)).status, 403);
  assert.equal((await (await request()).json()).user.role, "物料计划");
  await db.prepare("UPDATE users SET role = '仓库'").run();
  assert.equal((await (await request()).json()).user.role, "仓库");
  await request("/logout", {});
  assert.equal((await request()).status, 401);
  await signIn();
  await db.prepare("UPDATE sessions SET expires_at = 0").run();
  assert.equal((await request()).status, 401);
  await signIn();
  await db.prepare("UPDATE users SET enabled = 0").run();
  assert.equal((await request("/login", credentials)).status, 401);
  await db.prepare("UPDATE users SET enabled = 1").run();
  assert.equal((await request()).status, 401);
  await signIn();
  await db
    .prepare("UPDATE users SET password_hash = ?")
    .bind("0".repeat(64))
    .run();
  assert.equal((await request()).status, 401);
  assert.equal(
    (await request("/login", { ...old, password: crypto.randomUUID() })).status,
    401,
  );
  assert.equal((await request("/login", old)).status, 200);
  assert.equal(
    await db
      .prepare("SELECT role FROM users WHERE name=?")
      .bind(old.name)
      .first("role"),
    "生产计划",
  );
  await db.prepare("DELETE FROM users WHERE name=?").bind(old.name).run();
  assert.equal((await request("/login", old)).status, 401);
});
import { readUsers } from "./legacy.mjs";
test("USERS 规范化账号与角色，保留密码和大小写", () => {
  const password = " Punctuation-!中文#% ";
  assert.deepEqual(
    readUsers(
      JSON.stringify([{ name: " Admin ", role: " 管理员 ", password }]),
    ),
    [{ name: "Admin", role: "管理员", password }],
  );
});
test("错误配置不泄露内容，拒绝短密码、非法角色和重复账号", () => {
  const u = { name: "sample", role: "跟单", password: "local-test-password" };
  for (const x of [
    null,
    "bad json",
    "{}",
    "[]",
    [{ ...u, password: 123456789012 }],
    [{ ...u, password: "short" }],
    [{ ...u, role: "unknown" }],
    [u, { ...u, name: " sample" }],
  ]) {
    assert.throws(
      () => readUsers(x),
      (e) =>
        e.message.includes("USERS") &&
        !e.message.includes("sample") &&
        !e.message.includes("local-test-password"),
    );
  }
  assert.deepEqual(readUsers([u, { name: "broken" }]), [
    { ...u, role: "交付计划" },
  ]);
});

test("正式密码和旧账号导入均接受 9 位、拒绝 8 位", () => {
  const user = { name: "测试", role: "只读", password: "abcdefghi" };
  assert.equal(validCredentials(user.name, user.password), true);
  assert.deepEqual(readUsers([user]), [user]);
  user.password = user.password.slice(0, 8);
  assert.equal(validCredentials(user.name, user.password), false);
  assert.throws(() => readUsers([user]), /9 位/);
});

test("原始期间粒度解析：支持日、ISO周、月并拒绝对错周次", () => {
  assert.deepEqual(parsePeriod("2027-01"), {
    granularity: "month",
    rawPeriod: "2027-01",
    period: "2027-01-01",
    periodEnd: "2027-01-31",
  });
  assert.deepEqual(parsePeriod("2027-w03"), {
    granularity: "week",
    rawPeriod: "2027-W03",
    period: "2027-01-18",
    periodEnd: "2027-01-24",
  });
  assert.deepEqual(parsePeriod("2027-01-15"), {
    granularity: "day",
    rawPeriod: "2027-01-15",
    period: "2027-01-15",
    periodEnd: "2027-01-15",
  });
  assert.throws(() => parsePeriod("2027-13"));
  assert.throws(() => parsePeriod("2027-W53"));
});

test("人工录入与需求变更：仅限 SRM/邮件来源、增量/清零/取消与版本留痕", () => {
  assert.deepEqual(demandSources, ["SRM", "邮件"]);
  const s = blank();
  const baseRow = {
    id: "FC-2027-01",
    kind: "月度预测",
    customer: "星海汽车",
    customerSite: "上海基地",
    part: "OEM-001",
    qty: 1000,
    rawPeriod: "2027-01",
    source: "SRM",
    owner: "林晓",
  };
  for (const badSource of ["手工", "CSV导入", "微盘", "金蝶"]) {
    assert.throws(
      () =>
        apply(s, {
          type: "order",
          rows: [{ ...baseRow, source: badSource }],
        }),
      /来源/,
    );
  }
  apply(s, {
    type: "order",
    rows: [
      baseRow,
      {
        ...baseRow,
        id: "FC-2027-02",
        part: "OEM-002",
        qty: 600,
        source: "邮件",
      },
    ],
  });
  assert.equal(s.orders.length, 2);
  assert.equal(s.demandRevisions[0].mode, "manual");
  assert.equal(s.demandRevisions[0].summary.added, 2);

  // 人工变更：增量更新 OEM-001、显式清零 OEM-002、再取消 OEM-002
  apply(s, {
    type: "reviseDemand",
    id: "FC-2027-01",
    qty: 1200,
    source: "SRM",
    ref: "SRM 上调1月预测",
  });
  apply(s, {
    type: "reviseDemand",
    id: "FC-2027-02",
    qty: 0,
    source: "邮件",
    ref: "客户邮件暂清零",
  });
  const o1 = s.orders.find((o) => o.id === "FC-2027-01");
  const o2 = s.orders.find((o) => o.id === "FC-2027-02");
  assert.equal(o1.qty, 1200);
  assert.equal(o1.rev, 2);
  assert.equal(o2.qty, 0);

  apply(s, {
    type: "reviseDemand",
    id: "FC-2027-02",
    cancel: true,
    source: "邮件",
    ref: "客户邮件确认取消旧件号预测",
  });
  assert.equal(s.orders.find((o) => o.id === "FC-2027-02").status, "已取消");
});

test("正式订单减量冲突阻断与调整批次后确认生效", () => {
  const s = fixture();
  apply(s, {
    type: "order",
    rows: [
      {
        id: "PO-100",
        kind: "正式订单",
        customer: "星海汽车",
        part: "OEM-A",
        qty: 100,
        rawPeriod: day(5),
        source: "SRM",
        owner: "林晓",
      },
    ],
  });
  apply(s, {
    type: "batch",
    id: "DL-1",
    po: "PO-100",
    site: "一厂",
    sku: "A",
    qty: 80,
    when: day(5) + "T09:00",
    dest: "总装仓",
  });
  apply(s, { type: "finish", id: "A", qty: 30, ref: "完工" });
  apply(s, { type: "ship", id: "DL-1", qty: 30, ref: "发货" });

  // 人工缩减至 60（低于已分批 80），暂存待确认，不能直接生效
  apply(s, {
    type: "reviseDemand",
    id: "PO-100",
    qty: 60,
    source: "邮件",
    ref: "客户减量通知",
  });
  const po = s.orders.find((o) => o.id === "PO-100");
  assert.equal(po.qty, 100);
  assert.equal(po.status, "待确认变更");
  assert.throws(() =>
    apply(s, {
      type: "confirmDemand",
      id: "PO-100",
      decision: "apply",
      note: "尝试直接生效",
    }),
  );

  // 不能缩减批次低于已发货 30，可缩减至 60 后再确认需求生效
  assert.throws(() =>
    apply(s, { type: "reviseBatch", id: "DL-1", qty: 20, ref: "错误缩减" }),
  );
  apply(s, { type: "reviseBatch", id: "DL-1", qty: 60, ref: "配合客户减量" });
  apply(s, {
    type: "confirmDemand",
    id: "PO-100",
    decision: "apply",
    note: "批次调整完成",
  });
  assert.equal(s.orders.find((o) => o.id === "PO-100").qty, 60);
  assert.equal(s.orders.find((o) => o.id === "PO-100").status, "生效中");
});

test("需求层级冲抵严格口径：确认包含才扣减，禁止负净需求与跨件号绑定", () => {
  const s = blank();
  const common = {
    customer: "星海汽车",
    part: "OEM-60201",
    owner: "林晓",
  };
  apply(s, {
    type: "order",
    rows: [
      {
        ...common,
        id: "FC-1",
        kind: "月度预测",
        qty: 10000,
        rawPeriod: "2027-01",
      },
      {
        ...common,
        id: "PO-1",
        kind: "正式订单",
        qty: 8000,
        rawPeriod: "2027-01-10",
      },
      {
        ...common,
        id: "WK-1",
        kind: "周滚动计划",
        qty: 2000,
        rawPeriod: "2027-W02",
      },
      {
        ...common,
        id: "DY-1",
        kind: "每日要货",
        qty: 500,
        rawPeriod: "2027-01-12",
      },
      {
        ...common,
        id: "PO-OTHER",
        part: "OEM-99999",
        kind: "正式订单",
        qty: 100,
        rawPeriod: "2027-01-10",
      },
    ],
  });
  assert.throws(() =>
    apply(s, {
      type: "offsetDemand",
      id: "OF-BAD",
      parentId: "FC-1",
      childId: "PO-OTHER",
      qty: 100,
    }),
  );
  apply(s, {
    type: "offsetDemand",
    id: "OF-1",
    parentId: "FC-1",
    childId: "PO-1",
    qty: 8000,
  });
  apply(s, {
    type: "offsetDemand",
    id: "OF-2",
    parentId: "PO-1",
    childId: "WK-1",
    qty: 2000,
  });
  apply(s, {
    type: "offsetDemand",
    id: "OF-3",
    parentId: "WK-1",
    childId: "DY-1",
    qty: 500,
  });
  assert.throws(() =>
    apply(s, {
      type: "offsetDemand",
      id: "OF-OVER",
      parentId: "FC-1",
      childId: "WK-1",
      qty: 2001,
    }),
  );
  const byId = new Map(analyze(s).orders.map((o) => [o.id, o]));
  assert.equal(byId.get("FC-1").netQty, 2000);
  assert.equal(byId.get("PO-1").netQty, 6000);
  assert.equal(byId.get("WK-1").netQty, 1500);
  assert.equal(byId.get("DY-1").netQty, 500);
});

test("一件多码与版本管控：可交付状态校验与角色隔离", () => {
  const s = fixture();
  apply(s, {
    type: "order",
    rows: [
      {
        id: "PO-MAP",
        kind: "正式订单",
        customer: "星海汽车",
        part: "OEM-MAP",
        qty: 20,
        rawPeriod: day(3),
        owner: "林晓",
      },
    ],
  });
  const mapAction = {
    type: "partMapping",
    id: "PM-OLD",
    customer: "星海汽车",
    part: "OEM-MAP",
    site: "一厂",
    sku: "A",
    scheme: "旧版 V1",
    priority: 2,
    canProduce: false,
    canDeliver: false,
    effectiveFrom: day(-60),
    effectiveTo: day(-1),
  };
  assert.throws(
    () => apply(s, mapAction, { name: "跟单", role: "交付计划" }),
    /权限/,
  );
  apply(s, mapAction, { name: "技术员", role: "技术" });
  apply(
    s,
    {
      ...mapAction,
      id: "PM-NEW",
      sku: "B",
      scheme: "新版 V2",
      priority: 1,
      canProduce: true,
      canDeliver: true,
      effectiveFrom: day(-5),
      effectiveTo: "",
    },
    { name: "技术员", role: "技术" },
  );
  assert.throws(
    () =>
      apply(s, {
        type: "batch",
        id: "DL-OLD",
        po: "PO-MAP",
        site: "一厂",
        sku: "A",
        qty: 10,
        when: day(3) + "T09:00",
        dest: "总装仓",
      }),
    /不可交付/,
  );
  apply(s, {
    type: "batch",
    id: "DL-NEW",
    po: "PO-MAP",
    site: "一厂",
    sku: "B",
    qty: 10,
    when: day(3) + "T09:00",
    dest: "总装仓",
  });
  apply(s, {
    type: "reviseDemand",
    id: "PO-MAP",
    qty: 5,
    source: "邮件",
    ref: "测试减量冲突",
  });
  assert.equal(s.orders.find((o) => o.id === "PO-MAP").status, "待确认变更");
});

test("当月正式订单与未来3月预测模式：期间校验、防重、待确认禁拆批及冲抵方向校验", () => {
  const s = fixture();
  const m1 = monthKey(1);

  // 1. 期间粒度须匹配需求类型
  for (const bad of [
    { id: "BAD-FC-1", kind: "月度预测", rawPeriod: day() },
    { id: "BAD-FC-2", kind: "月度预测", rawPeriod: "2027-W03" },
    { id: "BAD-WK", kind: "周滚动计划", rawPeriod: m1 },
    { id: "BAD-DY", kind: "每日要货", rawPeriod: m1 },
    { id: "BAD-PO", kind: "正式订单", rawPeriod: "2027-W03" },
  ]) {
    assert.throws(
      () =>
        apply(s, {
          type: "order",
          rows: [
            {
              ...bad,
              customer: "星海汽车",
              part: "OEM-001",
              qty: 100,
              source: "SRM",
              owner: "林晓",
            },
          ],
        }),
      /期间/,
    );
  }

  // 2. 防止同一客户+件号+月份的月度预测重复建档（新增与改期均校验）
  apply(s, {
    type: "order",
    rows: [
      {
        id: "FC-M1",
        kind: "月度预测",
        customer: "星海汽车",
        part: "OEM-001",
        qty: 500,
        rawPeriod: m1,
        source: "SRM",
        owner: "林晓",
      },
      {
        id: "FC-M2",
        kind: "月度预测",
        customer: "星海汽车",
        part: "OEM-001",
        qty: 600,
        rawPeriod: monthKey(2),
        source: "邮件",
        owner: "林晓",
      },
      {
        id: "PO-CUR",
        kind: "正式订单",
        customer: "星海汽车",
        part: "OEM-001",
        qty: 200,
        rawPeriod: day(),
        source: "SRM",
        owner: "林晓",
      },
    ],
  });
  assert.throws(
    () =>
      apply(s, {
        type: "order",
        rows: [
          {
            id: "FC-M1-DUP",
            kind: "月度预测",
            customer: "星海汽车",
            part: "OEM-001",
            qty: 300,
            rawPeriod: m1,
            source: "SRM",
            owner: "林晓",
          },
        ],
      }),
    /已存在同客户/,
  );
  assert.throws(
    () =>
      apply(s, {
        type: "reviseDemand",
        id: "FC-M2",
        qty: 600,
        rawPeriod: m1,
        source: "邮件",
        ref: "尝试调整到已有预测月份",
      }),
    /已存在同客户/,
  );

  // 3. 禁止反向冲抵（正式订单不能作为月度预测的上级）
  assert.throws(
    () =>
      apply(s, {
        type: "offsetDemand",
        id: "OF-REV",
        parentId: "PO-CUR",
        childId: "FC-M1",
        qty: 100,
      }),
    /冲抵方向/,
  );

  // 4. 正式订单存在待确认变更时禁止分解至交付计划，确认/驳回后恢复拆批
  apply(s, {
    type: "batch",
    id: "DL-CUR-1",
    po: "PO-CUR",
    site: "一厂",
    sku: "A",
    qty: 50,
    when: day(2) + "T09:00",
    dest: "总装仓",
  });
  apply(s, {
    type: "reviseDemand",
    id: "PO-CUR",
    qty: 40,
    source: "邮件",
    ref: "客户减量待核",
  });
  assert.throws(
    () =>
      apply(s, {
        type: "batch",
        id: "DL-CUR-2",
        po: "PO-CUR",
        site: "一厂",
        sku: "A",
        qty: 10,
        when: day(3) + "T09:00",
        dest: "总装仓",
      }),
    /待确认变更/,
  );
  apply(s, {
    type: "confirmDemand",
    id: "PO-CUR",
    decision: "reject",
    note: "核对后按原单 200 件执行",
  });
  apply(s, {
    type: "batch",
    id: "DL-CUR-2",
    po: "PO-CUR",
    site: "一厂",
    sku: "A",
    qty: 10,
    when: day(3) + "T09:00",
    dest: "总装仓",
  });

  // 5. 演示数据包含未来3个月预测且所有需求来源均为 SRM 或邮件
  const demo = sample();
  assert.ok(demo.customerInfos.length > 0);
  const analyzed = analyze(demo).orders;
  assert.ok(analyzed.every((x) => demandSources.includes(x.source)));
  const forecasts = analyzed.filter((x) => x.kind === "月度预测");
  assert.equal(forecasts.length, 3);
  assert.deepEqual(
    forecasts.map((x) => x.rawPeriod),
    [monthKey(1), monthKey(2), monthKey(3)],
  );
});

test("客户信息集中维护，新增需求仅需确认件号、数量、类型与时间", () => {
  const s = blank();
  const ci = {
    type: "customerInfo",
    id: "CI-X1-01",
    customer: "星海汽车",
    project: "X11 平台",
    customerSite: "上海基地",
    part: "OEM-X11",
    dest: "星海总装二仓",
    defaultSource: "邮件",
  };
  assert.throws(() => apply(s, ci, { name: "计划", role: "生产计划" }), /权限/);
  apply(s, ci, { name: "林晓", role: "交付计划" });
  assert.throws(
    () =>
      apply(s, { ...ci, id: "CI-X1-DUP" }, { name: "林晓", role: "交付计划" }),
    /已存在/,
  );

  // 仅传 customerInfoId + kind + qty + rawPeriod 即可带出客户、项目、基地、件号、收货点与默认来源
  apply(
    s,
    {
      type: "order",
      rows: [
        {
          id: "PO-CI-1",
          customerInfoId: "CI-X1-01",
          kind: "正式订单",
          qty: 320,
          rawPeriod: day(3),
          owner: "林晓",
        },
      ],
    },
    { name: "林晓", role: "交付计划" },
  );
  const created = s.orders.find((o) => o.id === "PO-CI-1");
  assert.equal(created.customer, "星海汽车");
  assert.equal(created.project, "X11 平台");
  assert.equal(created.customerSite, "上海基地");
  assert.equal(created.part, "OEM-X11");
  assert.equal(created.dest, "星海总装二仓");
  assert.equal(created.source, "邮件");

  apply(s, { type: "customerInfo", op: "remove", id: "CI-X1-01" });
  assert.equal(s.customerInfos.length, 0);
});

test("月度正式订单分次下推、追加、调整和取消保留历史", () => {
  const s = fixture();
  apply(s, {
    type: "order",
    rows: [
      {
        id: "M",
        customer: "客户",
        part: "001",
        qty: 100,
        kind: "正式订单",
        period: monthKey(),
        owner: "林",
      },
    ],
  });
  const check = (allocated, extra, remaining, extraDelta) => {
    const snapshot = s.logs[0].deliveryChanges[0];
    assert.deepEqual(
      [
        snapshot.allocated,
        snapshot.extra,
        snapshot.remaining,
        snapshot.extraDelta,
      ],
      [allocated, extra, remaining, extraDelta],
    );
    assert.equal(s.orders[0].qty, 100);
  };
  check(0, 0, 100, 0);
  const batch = {
    type: "batch",
    po: "M",
    site: "一厂",
    sku: "A",
    when: day() + "T10:00",
    dest: "一号仓",
  };
  apply(s, { ...batch, id: "D1", qty: 70 });
  check(70, 0, 30, 0);
  apply(s, { ...batch, id: "D2", qty: 40 });
  check(110, 10, 0, 10);
  apply(s, { ...batch, id: "D3", qty: 5 });
  check(115, 15, 0, 5);
  apply(s, { type: "reviseBatch", id: "D2", qty: 50, ref: "增量" });
  check(125, 25, 0, 10);
  apply(s, { type: "reviseBatch", id: "D2", qty: 0, ref: "取消" });
  check(75, 0, 25, -25);
  assert.equal(s.logs[3].deliveryChanges[0].extra, 10);
});

import { parseGrid } from "./matrix.mjs";
test("Excel 数量矩阵保留空格位置，拒绝越界和非法数量", () => {
  assert.deepEqual(parseGrid("1\t\t2\r\n3\t4\t0\r\n", 3, 2), [
    ["1", "", "2"],
    ["3", "4", "0"],
  ]);
  for (const v of ["-2", "0.1", "abc", "1\t2", "1\n2"])
    assert.throws(() => parseGrid(v, 1, 1));
});
test("项目批量下推整单校验并按需求记录差额", () => {
  const s = fixture();
  apply(s, {
    type: "order",
    rows: ["P", "Q"].map((id) => ({
      id,
      customer: "客户",
      project: "A",
      part: id,
      qty: 30,
      kind: "正式订单",
      period: monthKey(),
      owner: "林",
    })),
  });
  const row = {
    po: "P",
    qty: 20,
    site: "一厂",
    sku: "A",
    dest: "仓库",
    when: day() + "T09:00",
  };
  const a = {
    type: "batch",
    project: "A",
    month: monthKey(),
    id: "DL",
    rows: [row, { ...row, when: day(1) + "T09:00" }, { ...row, po: "Q" }],
  };
  const saved = structuredClone(s);
  for (const bad of [
    { ...a, project: "X" },
    { ...a, rows: [row, row] },
    { ...a, rows: [row, { ...row, po: "Q", qty: -1 }] },
  ]) {
    assert.throws(() => apply(s, bad));
    assert.deepEqual(s, saved);
  }
  assert.throws(() => apply(s, a, { role: "只读" }));
  apply(s, a, { role: "交付计划", name: "林" });
  assert.equal(s.version, saved.version + 1);
  assert.deepEqual(
    s.batches.map((b) => b.id),
    ["DL-1", "DL-2", "DL-3"],
  );
  assert.deepEqual(
    s.logs[0].deliveryChanges
      .slice()
      .sort((a, b) => a.po.localeCompare(b.po))
      .map((x) => [x.extra, x.remaining]),
    [
      [10, 0],
      [0, 10],
    ],
  );
  assert.throws(() => apply(s, a));
});

test("仓储模块：库位管理、入库上架、移库、出库联动交付批次与权限控制", async () => {
  const { binStockTotal, findLocationByScan } = await import("./domain.mjs");
  const s = blank();
  apply(s, {
    type: "item",
    site: "一厂 · 主仓",
    sku: "AF-3101",
    name: "星环氛围灯",
    lead: 10,
    stock: 100,
  });
  apply(s, {
    type: "order",
    rows: [
      {
        id: "PO-WH-1",
        customer: "星海汽车",
        part: "OEM-1",
        qty: 60,
        kind: "正式订单",
        rawPeriod: day(2),
        source: "SRM",
        owner: "林晓",
      },
    ],
  });
  apply(s, {
    type: "batch",
    id: "DL-WH-1",
    po: "PO-WH-1",
    site: "一厂 · 主仓",
    sku: "AF-3101",
    qty: 60,
    when: day(2) + "T09:00",
    dest: "星海总装仓",
  });

  // 1. 权限隔离：只读和交付计划不可操作仓储
  assert.throws(
    () =>
      apply(
        s,
        {
          type: "whLocation",
          site: "一厂 · 主仓",
          zone: "A区",
          code: "A-01-01",
          locType: "成品位",
          capacity: 200,
        },
        { role: "只读", name: "访客" },
      ),
    /无操作权限/,
  );

  // 2. 仓库角色新增库位与扫码查找
  apply(
    s,
    {
      type: "whLocation",
      site: "一厂 · 主仓",
      zone: "A区",
      code: "A-01-01",
      locType: "成品位",
      capacity: 200,
    },
    { role: "仓库", name: "仓管员" },
  );
  apply(
    s,
    {
      type: "whLocation",
      site: "一厂 · 主仓",
      zone: "P区",
      code: "P-01-01",
      locType: "拣货位",
      capacity: 80,
    },
    { role: "仓库", name: "仓管员" },
  );
  assert.equal(findLocationByScan(s, "a-01-01")?.id, "LOC-A-01-01");
  assert.equal(findLocationByScan(s, "LOC-P-01-01")?.code, "P-01-01");

  // 3. 台账分配上架：不重复增加总台账，超未上架拒绝
  assert.throws(
    () =>
      apply(s, {
        type: "whInbound",
        bizType: "台账分配上架",
        locId: "LOC-A-01-01",
        sku: "AF-3101",
        qty: 120,
        ref: "超额上架",
      }),
    /未上架/,
  );
  apply(s, {
    type: "whInbound",
    bizType: "台账分配上架",
    locId: "LOC-A-01-01",
    sku: "AF-3101",
    qty: 80,
    ref: "期初上架",
  });
  assert.equal(s.items[0].stock, 100);
  assert.equal(binStockTotal(s, "一厂 · 主仓", "AF-3101"), 80);

  // 4. 采购入库：同步增加库位库存与总台账
  apply(s, {
    type: "whInbound",
    bizType: "采购入库",
    locId: "LOC-A-01-01",
    sku: "AF-3101",
    qty: 20,
    ref: "CG-001",
  });
  assert.equal(s.items[0].stock, 120);
  assert.equal(binStockTotal(s, "一厂 · 主仓", "AF-3101"), 100);

  // 5. 库位移动：总量不变，检验容量上限
  assert.throws(
    () =>
      apply(s, {
        type: "whMove",
        locId: "LOC-A-01-01",
        toLocId: "LOC-P-01-01",
        sku: "AF-3101",
        qty: 90,
        ref: "超容量移库",
      }),
    /容量上限/,
  );
  apply(s, {
    type: "whMove",
    locId: "LOC-A-01-01",
    toLocId: "LOC-P-01-01",
    sku: "AF-3101",
    qty: 50,
    ref: "补货至拣货位",
  });
  assert.equal(s.items[0].stock, 120);
  assert.equal(
    s.whStocks.find((w) => w.locId === "LOC-P-01-01")?.qty,
    50,
  );

  // 6. 非空库位禁止删除
  assert.throws(
    () =>
      apply(s, {
        type: "whLocation",
        op: "remove",
        id: "LOC-P-01-01",
      }),
    /仍有库存/,
  );

  // 7. 交付拣货出库：扣减库位库存、扣减台账库存、同步增加交付批次已发量
  apply(
    s,
    {
      type: "whOutbound",
      bizType: "交付拣货",
      locId: "LOC-P-01-01",
      sku: "AF-3101",
      batchId: "DL-WH-1",
      qty: 40,
      ref: "JH-001",
    },
    { role: "仓库", name: "仓管员" },
  );
  assert.equal(s.items[0].stock, 80);
  assert.equal(s.batches[0].sent, 40);
  assert.equal(
    s.whStocks.find((w) => w.locId === "LOC-P-01-01")?.qty,
    10,
  );

  // 8. 其他出库：扣减库位与台账
  apply(s, {
    type: "whOutbound",
    bizType: "其他出库",
    locId: "LOC-P-01-01",
    sku: "AF-3101",
    qty: 10,
    ref: "CK-002",
  });
  assert.equal(s.items[0].stock, 70);
  assert.equal(
    s.whStocks.find((w) => w.locId === "LOC-P-01-01"),
    undefined,
  );

  // 9. 清空后可删除库位
  apply(s, { type: "whLocation", op: "remove", id: "LOC-P-01-01" });
  assert.equal(s.whLocations.length, 1);
});

test("领料单下发与 PDA 逐项拣料消单联动库存", () => {
  const s = blank();
  apply(s, {
    type: "item",
    site: "一厂 · 主仓",
    sku: "MD-3107",
    name: "发光模组",
    lead: 5,
    stock: 200,
  });
  apply(s, {
    type: "item",
    site: "一厂 · 主仓",
    sku: "CN-3108",
    name: "连接器",
    lead: 10,
    stock: 150,
  });
  apply(s, {
    type: "item",
    site: "一厂 · 主仓",
    sku: "AF-3101",
    name: "星环灯",
    lead: 12,
    stock: 0,
  });
  apply(s, {
    type: "bom",
    site: "一厂 · 主仓",
    sku: "AF-3101",
    bom: [
      { sku: "MD-3107", rate: 1 },
      { sku: "CN-3108", rate: 2 },
    ],
  });
  apply(s, {
    type: "whLocation",
    site: "一厂 · 主仓",
    zone: "B区",
    code: "B-01-01",
    locType: "原料位",
    capacity: 1000,
  });
  apply(s, {
    type: "whInbound",
    bizType: "台账分配上架",
    locId: "LOC-B-01-01",
    sku: "MD-3107",
    qty: 200,
    ref: "上架1",
  });
  apply(s, {
    type: "whInbound",
    bizType: "台账分配上架",
    locId: "LOC-B-01-01",
    sku: "CN-3108",
    qty: 150,
    ref: "上架2",
  });
  apply(
    s,
    {
      type: "plan",
      id: "PP-PICK-1",
      site: "一厂 · 主仓",
      sku: "AF-3101",
      qty: 30,
      due: day(5),
      owner: "王磊",
    },
    { role: "生产计划", name: "王磊" },
  );

  // 1. 生产计划直接下发领料单
  apply(
    s,
    {
      type: "whPickCreate",
      id: "PK-TEST-1",
      planId: "PP-PICK-1",
    },
    { role: "生产计划", name: "王磊" },
  );
  assert.equal(s.whPickTasks.length, 1);
  assert.equal(s.whPickTasks[0].items.length, 2);
  assert.equal(s.whPickTasks[0].items[1].needQty, 60);

  // 2. 仓库完成第 1 项拣料，该项消单
  apply(
    s,
    {
      type: "whPickDo",
      taskId: "PK-TEST-1",
      lineId: "L1",
      locId: "LOC-B-01-01",
      qty: 30,
    },
    { role: "仓库", name: "仓管员" },
  );
  assert.equal(s.whPickTasks[0].items[0].done, true);
  assert.equal(s.whPickTasks[0].items[1].done, false);
  assert.equal(s.whPickTasks[0].status, "部分完成");
  assert.equal(s.items.find((i) => i.sku === "MD-3107").stock, 170);

  // 3. 完成第 2 项拣料，整单已完成
  apply(
    s,
    {
      type: "whPickDo",
      taskId: "PK-TEST-1",
      lineId: "L2",
    },
    { role: "仓库", name: "仓管员" },
  );
  assert.equal(s.whPickTasks[0].items[1].done, true);
  assert.equal(s.whPickTasks[0].status, "已完成");
  assert.equal(s.items.find((i) => i.sku === "CN-3108").stock, 90);

  // 4. 手工下发并取消领料单
  apply(s, {
    type: "whPickCreate",
    id: "PK-TEST-2",
    site: "一厂 · 主仓",
    title: "临时补料",
    items: [{ sku: "MD-3107", qty: 10 }],
  });
  apply(s, { type: "whPickCancel", taskId: "PK-TEST-2" });
  assert.equal(
    s.whPickTasks.find((t) => t.id === "PK-TEST-2").status,
    "已取消",
  );
});


import {
  buildPackagingCatalog,
  calculatePackaging,
  computeLineNeed,
  inferCalcRule,
  normalizeBomRow,
  parsePastedPlans,
  ceilSafe,
} from "./packaging.mjs";

const packRows = [
  {
    id: 1,
    project: "甲",
    customer_code: "A",
    sku: "X",
    product_name: "左灯",
    package_code: "P",
    package_name: "隔板",
    category: "纸板",
    spec: "大",
    capacity: 100,
    usage: 8,
  },
  {
    id: 2,
    project: "甲",
    customer_code: "A",
    sku: "X",
    product_name: "左灯",
    package_code: "B",
    package_name: "PE袋",
    category: "包装袋",
    spec: "中",
    capacity: 100,
    usage: 100,
  },
  {
    id: 3,
    project: "乙",
    customer_code: "B",
    sku: "Y",
    product_name: "左灯",
    package_code: "P",
    package_name: "隔板",
    category: "纸板",
    spec: "大",
    capacity: 100,
    usage: 8,
  },
  {
    id: 4,
    project: "乙",
    customer_code: "C",
    sku: "Z",
    product_name: "左灯",
    package_code: "Q",
    package_name: "气泡袋",
    category: "包装袋",
    spec: "小",
    capacity: 1,
    usage: 1,
  },
];

test("自动计料规则判定与浮点安全向上取整", () => {
  assert.equal(ceilSafe(30 * 0.1), 3);
  assert.equal(ceilSafe(3.0001), 4);
  assert.equal(inferCalcRule({ capacity: 100, usage: 8 }).mode, "per_box");
  assert.equal(inferCalcRule({ capacity: 100, usage: 100 }).mode, "per_piece");
  assert.equal(inferCalcRule({ capacity: 50, usage: 100 }).mode, "per_piece");
  assert.equal(inferCalcRule({ capacity: 1, usage: 1 }).mode, "per_piece");
  assert.equal(inferCalcRule({ capacity: 100, usage: 0 }).mode, "zero");
  // 101 pcs, capacity 100, usage 8 -> 2 boxes * 8 = 16 dividers.
  assert.equal(computeLineNeed({ capacity: 100, usage: 8 }, 101).need, 16);
  // 101 pcs, capacity 100, usage 100 -> per piece = 101 bags (not 200!).
  assert.equal(computeLineNeed({ capacity: 100, usage: 100 }, 101).need, 101);
  // Fractional pallet usage: 101 pcs, cap 20 (6 boxes), usage 0.0625 -> ceil(0.375) = 1.
  assert.equal(computeLineNeed({ capacity: 20, usage: 0.0625 }, 101).need, 1);
  assert.equal(computeLineNeed({ capacity: 100, usage: 8 }, 0).need, 0);
});

test("包装按自动判定计料，同码合并，支持粘贴解析与校验", () => {
  const c = buildPackagingCatalog(packRows);
  const plans = parsePastedPlans(
    c,
    "编码, 数量\nX, 101\n乙\tY\t1\nX, 0",
  );
  const result = calculatePackaging(c, plans);
  const totalMap = new Map(result.totals.map((t) => [t.code, t]));
  assert.equal(totalMap.get("P").need, 24);
  assert.deepEqual([...totalMap.get("P").projects], ["甲", "乙"]);
  assert.equal(totalMap.get("B").need, 101);
  assert.equal(totalMap.get("Q"), undefined);
  assert.throws(() => parsePastedPlans(c, "UNKNOWN, 5"), /唯一匹配/);
  assert.throws(
    () => normalizeBomRow({ ...packRows[0], capacity: 0 }),
    /大于 0/,
  );
  assert.throws(
    () => normalizeBomRow({ ...packRows[0], usage: -1 }),
    /大于或等于 0/,
  );
});

test("重复包装仅告警并阻止受影响产品计算，不阻断整页加载", () => {
  const c = buildPackagingCatalog([
    ...packRows,
    { ...packRows[2], id: 99, package_code: "p" },
  ]);
  assert.equal(c.warnings.length, 1);
  const a = { id: JSON.stringify(["甲", "A", "X"]), qty: 1 };
  const b = { id: JSON.stringify(["乙", "B", "Y"]), qty: 1 };
  assert.equal(calculatePackaging(c, [a]).totals.length, 2);
  assert.throws(() => calculatePackaging(c, [a, b]), /重复/);
  assert.throws(() => calculatePackaging(c, [a, a]), /合并计划/);
  for (const qty of [null, -1, 0.5, NaN])
    assert.throws(() => calculatePackaging(c, [{ ...a, qty }]), /非负整数/);
});

import {
  buildProductBomCatalog,
  calculatePackagingForPlans,
  packagingByProduct,
  calculateUnifiedBom,
  computeBomLineNeed,
  isCartonMaterial,
  isPackagingMaterial,
  normalizeProductBomRow,
  sampleProductBom,
} from "./product-bom.mjs";

test("统一 BOM 分子/分母校验与计料规则（按整箱 / 按件直耗 / 重复行汇总）", () => {
  const row = normalizeProductBomRow({
    project: "C10",
    product_name: "左仪表台氛围灯",
    sku: "AA02-01FL101-02",
    customer_code: "8041150-BA01",
    component_sku: "",
    numerator: "",
    denominator: "",
  });
  assert.equal(row.component_sku, "");
  assert.equal(row.numerator, 0);
  assert.equal(row.denominator, 1);

  assert.throws(
    () =>
      normalizeProductBomRow({
        project: "C10",
        product_name: "左仪表台氛围灯",
        sku: "AA02-01FL101-02",
        component_sku: "AA02-01FL101-02",
        numerator: 1,
        denominator: 1,
      }),
    /自身/,
  );
  assert.throws(
    () =>
      normalizeProductBomRow({
        project: "C10",
        product_name: "左仪表台氛围灯",
        sku: "AA02-01FL101-02",
        component_sku: "MD-01",
        numerator: 0,
        denominator: 1,
      }),
    /大于 0/,
  );
  assert.throws(
    () =>
      normalizeProductBomRow({
        project: "C10",
        product_name: "左仪表台氛围灯",
        sku: "AA02-01FL101-02",
        component_sku: "",
        numerator: 2,
        denominator: 1,
      }),
    /子项物料编码/,
  );

  // 整箱包装识别：包含纸箱/外箱/吸塑盘/隔板/卡格/珍珠棉/干燥剂/袋类，排除胶带、标签等辅材与原料
  assert.equal(isCartonMaterial({ component_name: "纸箱600×400×300" }), true);
  assert.equal(isCartonMaterial({ component_name: "外箱990×460×280" }), true);
  assert.equal(isCartonMaterial({ component_name: "吸塑托盘" }), true);
  assert.equal(isCartonMaterial({ component_name: "防静电吸塑托盘 (AU436)" }), true);
  assert.equal(isCartonMaterial({ component_name: "706纸隔板（365×300）" }), true);
  assert.equal(isCartonMaterial({ component_name: "运输用隔板" }), true);
  assert.equal(isCartonMaterial({ component_name: "横卡格（565×55）" }), true);
  assert.equal(isCartonMaterial({ component_name: "珍珠棉" }), true);
  assert.equal(isCartonMaterial({ component_name: "干燥剂" }), true);
  assert.equal(isCartonMaterial({ component_name: "PE袋80×450" }), true);
  assert.equal(isCartonMaterial({ component_name: "防静电白色PE袋" }), true);
  assert.equal(isCartonMaterial({ component_name: "包装袋" }), true);
  assert.equal(isCartonMaterial({ component_name: "自封袋" }), true);
  assert.equal(isCartonMaterial({ component_name: "封箱胶带" }), false);
  assert.equal(isCartonMaterial({ component_name: "外箱标签" }), false);
  assert.equal(isCartonMaterial({ component_name: "静电防护标签" }), false);
  assert.equal(isCartonMaterial({ component_name: "电线（黑-原料）" }), false);

  // 纸箱、吸塑盘、隔板、珍珠棉、袋类、干燥剂按整箱向上取整
  assert.equal(
    computeBomLineNeed(
      { component_name: "外箱990×460×280", numerator: 4, denominator: 72, unit: "Pcs" },
      100,
    ).need,
    8, // ceil(100/72)=2箱 × 4 = 8
  );
  assert.equal(
    computeBomLineNeed(
      { component_name: "纸箱", numerator: 12, denominator: 4800, unit: "Pcs" },
      5000,
    ).need,
    24, // ceil(5000/4800)=2箱 × 12 = 24
  );
  assert.equal(
    computeBomLineNeed(
      { component_name: "防静电吸塑托盘 (AU436)", numerator: 6, denominator: 60, unit: "Pcs" },
      100,
    ).need,
    12, // ceil(100/60)=2箱 × 6 = 12
  );
  assert.equal(
    computeBomLineNeed(
      { component_name: "706纸隔板（365×300）", numerator: 4, denominator: 150, unit: "Pcs" },
      200,
    ).need,
    8, // ceil(200/150)=2箱 × 4 = 8
  );
  assert.equal(
    computeBomLineNeed(
      { component_name: "珍珠棉", numerator: 4, denominator: 72, unit: "Pcs" },
      100,
    ).need,
    8, // ceil(100/72)=2箱 × 4 = 8
  );
  assert.equal(
    computeBomLineNeed(
      { component_name: "PE袋80×450", numerator: 10, denominator: 72, unit: "Pcs" },
      100,
    ).need,
    20, // ceil(100/72)=2箱 × 10 = 20
  );
  // 非整箱包装（胶带、标签等辅材）即使分母 > 1 仍按比例折算
  assert.equal(
    computeBomLineNeed(
      { component_name: "封箱胶带", numerator: 1, denominator: 72, unit: "M" },
      100,
    ).need,
    1.3889, // round4(100 * 1 / 72)
  );
  // 连续计量单位（M / KG）：分母=1 按件保留小数
  assert.equal(
    computeBomLineNeed({ numerator: 0.252, denominator: 1, unit: "M" }, 100).need,
    25.2,
  );
  assert.equal(
    computeBomLineNeed({ numerator: 0.0005, denominator: 1, unit: "KG" }, 100).need,
    0.05,
  );

  const catalog = buildProductBomCatalog(sampleProductBom());
  assert.ok(catalog.projects.includes("X1 平台"));
  const x1Products = catalog.byProject.get("X1 平台");
  assert.equal(x1Products.length, 2);
  const star = x1Products.find((p) => p.sku === "AF-3101");
  assert.equal(star.bom.length, 4);

  // 重复电线行自动累加
  const harness = catalog.byProject.get("L5 轿跑")[0];
  const calc = calculateUnifiedBom(catalog, [
    { key: star.key, qty: 100 },
    { key: harness.key, qty: 100 },
  ]);
  const totals = new Map(calc.totals.map((t) => [t.code, t.need]));
  assert.equal(totals.get("EX11-23XX102-01"), 2); // 外箱按整箱：ceil(100/72)*1
  assert.equal(totals.get("GA05-26XX012-01"), 8); // 珍珠棉按整箱：ceil(100/72)*4
  assert.equal(totals.get("EX03-23XX001-01"), 37.4); // 100*(0.252+0.122)
});

test("生产计划齐套优先读取统一 product_bom（解决旧 item.bom 为空误报无 BOM）并按包装整箱/辅材比例扣料", () => {
  const s = blank();
  s.items.push(
    { site: "主仓", sku: "G65", name: "G65 总成", stock: 0, lead: 0, bom: [] },
    { site: "主仓", sku: "CTN-01", name: "纸箱", stock: 2, lead: 7, bom: [] },
    { site: "主仓", sku: "EPE-01", name: "珍珠棉", stock: 10, lead: 7, bom: [] },
    { site: "主仓", sku: "TAPE-01", name: "封箱胶带", stock: 5, lead: 7, bom: [] },
    { site: "主仓", sku: "WIRE-01", name: "电线", stock: 100, lead: 14, bom: [] },
  );
  apply(
    s,
    {
      type: "plan",
      id: "PP-G65",
      project: "G65",
      productName: "G65 总成",
      sku: "g65", // 验证大小写兼容
      site: "主仓",
      qty: 100,
      startDate: day(1),
    },
    { name: "计划员", role: "生产计划" },
  );
  const bomRows = [
    { id: 1, seq: 1, project: "G65", sku: "G65", product_name: "G65 总成", site: "主仓", component_sku: "CTN-01", component_name: "纸箱", unit: "Pcs", numerator: 1, denominator: 72 },
    { id: 2, seq: 2, project: "G65", sku: "G65", product_name: "G65 总成", site: "主仓", component_sku: "EPE-01", component_name: "珍珠棉", unit: "Pcs", numerator: 4, denominator: 72 },
    { id: 3, seq: 3, project: "G65", sku: "G65", product_name: "G65 总成", site: "主仓", component_sku: "TAPE-01", component_name: "封箱胶带", unit: "M", numerator: 1, denominator: 72 },
    { id: 4, seq: 4, project: "G65", sku: "G65", product_name: "G65 总成", site: "主仓", component_sku: "WIRE-01", component_name: "电线", unit: "M", numerator: 0.252, denominator: 1 },
    { id: 5, seq: 5, project: "G65", sku: "G65", product_name: "G65 总成", site: "主仓", component_sku: "WIRE-01", component_name: "电线", unit: "M", numerator: 0.122, denominator: 1 },
  ];

  // 不传 bomRows 时仍兼容旧 item.bom（为空）
  const legacyPlan = analyze(s).plans.find((p) => p.id === "PP-G65");
  assert.equal(legacyPlan.parts.length, 0);

  // 传入统一 product_bom 后立即算出齐套
  const plan = analyze(s, bomRows).plans.find((p) => p.id === "PP-G65");
  assert.equal(plan.bomSource, "product_bom");
  assert.equal(plan.unlinked, false);
  assert.equal(plan.parts.length, 4); // 重复电线合并为 1 行
  assert.equal(plan.ready, 100);
  const bySku = new Map(plan.parts.map((m) => [m.sku, m]));
  assert.equal(bySku.get("CTN-01").need, 2);
  assert.equal(bySku.get("CTN-01").ruleLabel, "按整箱");
  assert.equal(bySku.get("EPE-01").need, 8);
  assert.equal(bySku.get("EPE-01").ruleLabel, "按整箱");
  assert.equal(bySku.get("TAPE-01").need, 1.3889);
  assert.equal(bySku.get("TAPE-01").ruleLabel, "按比例折算");
  assert.equal(bySku.get("WIRE-01").need, 37.4);

  // 完工 50 件：纸箱扣 ceil(50/72)*1 = 1，珍珠棉扣 ceil(50/72)*4 = 4，封箱胶带扣 round4(50/72) = 0.6944，电线扣 18.7
  apply(
    s,
    { type: "finish", id: "PP-G65", qty: 50, ref: "WO-1" },
    { name: "仓管", role: "仓库" },
    { bomRows },
  );
  const stock = (sku) => s.items.find((i) => i.sku === sku).stock;
  assert.equal(stock("G65"), 50);
  assert.equal(stock("CTN-01"), 1);
  assert.equal(stock("EPE-01"), 6);
  assert.equal(stock("TAPE-01"), 4.3056);
  assert.equal(stock("WIRE-01"), 81.3);

  // 缺子件库存档案时标记 missingItem 且 ready=0，不报错
  const sMissing = blank();
  sMissing.items.push({ site: "主仓", sku: "G65", name: "G65 总成", stock: 0, lead: 0, bom: [] });
  sMissing.plans.push({ id: "PP-G65-2", project: "G65", sku: "G65", site: "主仓", qty: 10, done: 0, startDate: day(1), due: day(1) });
  const pMissing = analyze(sMissing, bomRows).plans[0];
  assert.equal(pMissing.ready, 0);
  assert.equal(pMissing.parts.every((m) => m.missingItem && m.material === null), true);
});

test("生产计划按项目、产品、数量、开工日录入并支持改期", () => {
  const s = blank();
  apply(
    s,
    {
      type: "plan",
      project: "C10左舵",
      productName: "左仪表台氛围灯",
      sku: "AA02-01FL101-02",
      qty: 500,
      startDate: day(2),
    },
    { name: "计划员", role: "生产计划" },
  );
  apply(
    s,
    {
      type: "plan",
      project: "CX810",
      productName: "中控氛围灯总成",
      qty: 64,
      startDate: day(0),
    },
    { name: "计划员", role: "生产计划" },
  );
  const plans = analyze(s).plans;
  assert.equal(plans.length, 2);
  assert.equal(plans[0].project, "CX810");
  assert.equal(plans[0].startDate, day(0));
  assert.equal(plans[0].unlinked, true);
  assert.equal(plans[0].ready, 0);
  assert.equal(plans[1].project, "C10左舵");
  assert.throws(
    () =>
      apply(
        s,
        { type: "finish", id: plans[0].id, qty: 1, ref: "RK" },
        { name: "仓管", role: "仓库" },
      ),
    /尚未关联仓库/,
  );
  apply(
    s,
    {
      type: "revise",
      id: plans[0].id,
      startDate: day(5),
      ref: "调整开工日",
    },
    { name: "计划员", role: "生产计划" },
  );
  const after = analyze(s).plans;
  assert.equal(after[0].project, "C10左舵");
  assert.equal(after[1].startDate, day(5));
  assert.equal(after[1].due, day(5));
});

test("D1 统一 product_bom 迁移与 /api/product-bom 增删改查（支持重复子件行）", async (t) => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "ws",
          bindings: { USERS: "[]" },
          modules: [
            "worker.mjs",
            "pack-materials-db.mjs",
            "domain.mjs",
            "demand.mjs",
            "warehouse.mjs",
            "material-issues.mjs",
            "auth.mjs",
            "legacy.mjs",
            "instant.mjs",
            "packaging.mjs",
            "packaging-db.mjs",
            "product-bom.mjs",
            "product-bom-db.mjs",
            "kingdee.mjs",
          ].map((path) => ({
            type: "ESModule",
            path,
          })),
          compatibilityDate: "2026-06-01",
          d1Databases: ["DB"],
          durableObjects: { STORE: { className: "Ledger", useSQLite: true } },
        },
      ],
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  for (const file of [
    "migrations/0001_auth.sql",
    "migrations/0002_planning_roles.sql",
    "migrations/0003_legacy.sql",
    "migrations/0004_admin_activation.sql",
    "migrations/0005_packaging_bom.sql",
    "migrations/0006_product_bom.sql",
    "migrations/0007_unified_bom.sql",
  ]) {
    const sql = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith("--"))
      .join(" ");
    await db.exec(sql);
  }
  const makeToken = async (name, role) => {
    const password = crypto.randomUUID();
    const { salt, hash } = await passwordHash(password);
    await db
      .prepare("INSERT INTO users(name, role, salt, password_hash) VALUES (?, ?, ?, ?)")
      .bind(name, role, salt, hash)
      .run();
    const loginRes = await mf.dispatchFetch("https://test.invalid/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, password }),
    });
    assert.equal(loginRes.status, 200);
    return (await loginRes.json()).token;
  };
  const techToken = await makeToken("技术员", "技术");
  const planToken = await makeToken("计划员", "生产计划");
  const req = (path, method, token, body) =>
    mf.dispatchFetch("https://test.invalid" + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const empty = await (await req("/api","GET",techToken)).json();
  assert.deepEqual(empty.packMaterials, []);
  const codes = ["TEST-PAD","TEST-SHEET"];
  for (const [index, code] of codes.entries()) {
    const create = {type:"packMaterial", op:"create", code, name:"测试包材", version:empty.version + index};
    assert.equal((await req("/api","POST",techToken,create)).status,200);
  }
  const initial = await (await req("/api","GET",techToken)).json();
  assert.equal(initial.packMaterials.length, codes.length);
  assert.ok(initial.packMaterials.every(r => r.active && r.site === "包材库"));
  const change = {type:"packMaterial",op:"status",codes,active:false,version:initial.version};
  assert.equal((await req("/api","POST",planToken,change)).status,400);
  assert.equal((await req("/api","POST",techToken,change)).status,200);
  assert.equal((await req("/api","POST",techToken,change)).status,409);
  const updated = await (await req("/api","GET",techToken)).json();
  assert.deepEqual(updated.packMaterials.filter(r=>!r.active).map(r=>r.code),codes);
  const create = {type:"packMaterial",op:"create",code:"MAT-01",name:"垫板",version:updated.version};
  assert.equal((await req("/api","POST",techToken,create)).status,200);
  assert.equal((await req("/api","POST",techToken,{...create,code:"mat-01",version:++create.version})).status,400);
  assert.equal((await req("/api","POST",techToken,{...create,op:"edit",name:"新垫板"})).status,200);
  assert.equal((await req("/api","POST",techToken,{type:"packMaterial",op:"site",codes:[...codes,"MAT-01"],site:"备用库",version:create.version+1})).status,200);
  const saved = await (await req("/api","GET",planToken)).json();
  assert.equal(saved.packMaterials.find(r=>r.code==="MAT-01").name,"新垫板");
  assert.equal(saved.packMaterials.filter(r=>r.site==="备用库").length,3);

  // 确认 packaging_bom 已被移除，统一为 product_bom
  const tables = await db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='packaging_bom'")
    .all();
  assert.equal(tables.results.length, 0);

  // 计划员无写入权限
  const forbid = await req("/api/product-bom", "POST", planToken, {
    project: "C10",
    product_name: "左仪表台氛围灯",
    sku: "AA02-01FL101-02",
  });
  assert.equal(forbid.status, 403);

  // 技术员新增两条相同子件电线行（不同裁线长度）
  const wire1 = await req("/api/product-bom", "POST", techToken, {
    seq: 8,
    project: "C10",
    customer_code: "8041150-BA01",
    sku: "AA02-01FL101-02",
    product_name: "左仪表台氛围灯",
    component_sku: "EX03-23XX001-01",
    component_name: "电线（红-原料）",
    unit: "M",
    numerator: 0.252,
    denominator: 1,
  });
  assert.equal(wire1.status, 201);
  const { row } = await wire1.json();

  const wire2 = await req("/api/product-bom", "POST", techToken, {
    seq: 9,
    project: "C10",
    customer_code: "8041150-BA01",
    sku: "AA02-01FL101-02",
    product_name: "左仪表台氛围灯",
    component_sku: "EX03-23XX001-01",
    component_name: "电线（红-原料）",
    unit: "M",
    numerator: 0.122,
    denominator: 1,
  });
  assert.equal(wire2.status, 201);

  // 包装行：分子 4，分母 72
  const packRes = await req("/api/product-bom", "POST", techToken, {
    seq: 35,
    project: "C10",
    customer_code: "8041150-BA01",
    sku: "AA02-01FL101-02",
    product_name: "左仪表台氛围灯",
    component_sku: "GA05-26XX012-01",
    component_name: "珍珠棉",
    unit: "Pcs",
    numerator: 4,
    denominator: 72,
  });
  assert.equal(packRes.status, 201);

  // 计划员可读列表（/api/packaging-bom 别名也返回同一张表）
  const list = await (await req("/api/product-bom", "GET", planToken)).json();
  assert.equal(list.rows.length, 3);
  assert.equal(list.summary.boxLines, 1);
  const aliasList = await (await req("/api/packaging-bom", "GET", planToken)).json();
  assert.equal(aliasList.rows.length, 3);

  // 更新 & 删除
  const updRes = await req(`/api/product-bom/${row.id}`, "PUT", techToken, {
    ...row,
    numerator: 0.3,
  });
  assert.equal(updRes.status, 200);
  assert.equal((await updRes.json()).row.numerator, 0.3);

  const delRes = await req(`/api/product-bom/${row.id}`, "DELETE", techToken);
  assert.equal(delRes.status, 200);
  const listAfter = await (await req("/api/product-bom", "GET", planToken)).json();
  assert.equal(listAfter.rows.length, 2);
});

test("包装配料口径筛选、基于生产计划计料与直接发料 / PDA 拣料自动标识已配料", () => {
  const materials = ["CTN-1","EPE-1"].map(code => ({code, active:true}));
  const codes = new Set(["TEST-PAD"]);
  assert.equal(isPackagingMaterial({component_sku:" test-pad ", component_name:"垫板"}, codes), true);
  for (const component_name of ["外箱","标签","胶带","自定义共享辅料"])
    assert.equal(isPackagingMaterial({component_sku:"OTHER",component_name,denominator:72}, codes), false);

  const bomRows = [
    { id: 1, seq: 1, project: "X1", sku: "AF-1", product_name: "灯具A", site: "主仓", component_sku: "MD-1", component_name: "发光模组", unit: "Pcs", numerator: 1, denominator: 1 },
    { id: 2, seq: 2, project: "X1", sku: "AF-1", product_name: "灯具A", site: "主仓", component_sku: "CTN-1", component_name: "纸箱", unit: "Pcs", numerator: 1, denominator: 72 },
    { id: 3, seq: 3, project: "X1", sku: "AF-1", product_name: "灯具A", site: "主仓", component_sku: "EPE-1", component_name: "珍珠棉", unit: "Pcs", numerator: 4, denominator: 72 },
    { id: 4, seq: 4, project: "X1", sku: "AF-1", product_name: "灯具A", site: "主仓", component_sku: "TAPE-1", component_name: "封箱胶带", unit: "M", numerator: 1, denominator: 72 },
    { id: 5, seq: 5, project: "X1", sku: "AF-1", product_name: "灯具A", site: "主仓", component_sku: "LBL-1", component_name: "外箱标签", unit: "Pcs", numerator: 2, denominator: 1 },
  ];
  const catalog = buildProductBomCatalog(bomRows);

  // 2. 基于生产计划计算（使用剩余待产 qty - done，排除发光模组）
  const calcRes = calculatePackagingForPlans(catalog, [
    { id: "PP-1", project: "X1", sku: "AF-1", productName: "灯具A", site: "主仓", qty: 120, done: 20, startDate: day(1) },
    { id: "PP-2", project: "X1", sku: "AF-1", productName: "灯具A", site: "主仓", qty: 50, done: 0, startDate: day(2) },
  ], materials);
  const totMap = new Map(calcRes.totals.map((t) => [t.code, t]));
  assert.equal(totMap.has("MD-1"), false);
  // PP-1 left=100 -> ceil(100/72)=2箱；PP-2 left=50 -> ceil(50/72)=1箱；合计 3 箱
  assert.equal(totMap.get("CTN-1").need, 3);
  assert.equal(totMap.get("CTN-1").ruleKind, "box");
  assert.equal(totMap.get("EPE-1").need, 12); // (2+1)*4
  assert.equal(totMap.has("TAPE-1"), false);
  assert.equal(totMap.has("LBL-1"), false);

  const carton = totMap.get("CTN-1");
  const usage = packagingByProduct([
    ...carton.details,
    { ...carton.details[0], project: "X2", need: 4 },
    { ...carton.details[0], sku: "AF-2", product_name: "灯具B", need: 6 },
  ], catalog);
  assert.deepEqual(usage.map(u => [u.project, u.name, u.need]), [
    ["X1", "灯具A", 3], ["X2", "灯具A", 4], ["X1", "灯具B", 6],
  ]);

  // 3. 直接发料 packIssue 扣减台账+库位并标识已配料
  const s1 = blank();
  s1.packMaterials = materials;
  s1.items.push(
    { site: "主仓", sku: "AF-1", name: "灯具A", stock: 0, lead: 0, bom: [] },
    { site: "主仓", sku: "CTN-1", name: "纸箱", stock: 5, lead: 7, bom: [] },
    { site: "主仓", sku: "EPE-1", name: "珍珠棉", stock: 20, lead: 7, bom: [] },
    { site: "主仓", sku: "TAPE-1", name: "封箱胶带", stock: 10, lead: 7, bom: [] },

  );
  s1.whLocations.push({ id: "LOC-P1", site: "主仓", zone: "包材区", code: "P-01", type: "原料位", capacity: 0, active: true, note: "" });
  s1.whStocks.push(
    { site: "主仓", locId: "LOC-P1", sku: "CTN-1", qty: 5, batchNo: "", updatedAt: "" },
    { site: "主仓", locId: "LOC-P1", sku: "EPE-1", qty: 20, batchNo: "", updatedAt: "" },
    { site: "主仓", locId: "LOC-P1", sku: "TAPE-1", qty: 10, batchNo: "", updatedAt: "" },
  );
  apply(s1, { type: "plan", id: "PP-1", project: "X1", productName: "灯具A", sku: "AF-1", site: "主仓", qty: 100, startDate: day(1) }, { name: "计划员", role: "生产计划" });

  // 只读角色不可发料
  assert.throws(
    () => apply(s1, { type: "packIssue", planIds: ["PP-1"] }, { name: "访客", role: "只读" }, { bomRows }),
    /无操作权限/,
  );

  apply(
    s1,
    { type: "packIssue", planIds: ["PP-1"], ref: "PG-TEST-1", deductStock: true },
    { name: "仓管员", role: "仓库" },
    { bomRows },
  );
  const p1 = analyze(s1, bomRows).plans.find((p) => p.id === "PP-1");
  assert.equal(p1.packStatus, "已配料");
  assert.equal(p1.packRef, "PG-TEST-1");
  assert.equal(p1.packedBy, "仓管员");
  assert.equal(s1.items.find((i) => i.sku === "CTN-1").stock, 3);
  assert.equal(s1.items.find((i) => i.sku === "EPE-1").stock, 12);
  assert.equal(s1.items.find((i) => i.sku === "TAPE-1").stock, 10);
  assert.equal(s1.whDocs[0].bizType, "包装发料");

  // 4. 库存不足时默认拒绝，勾选 allowShortage 可扣至 0 并标识已配料
  apply(s1, { type: "plan", id: "PP-2", project: "X1", productName: "灯具A", sku: "AF-1", site: "主仓", qty: 500, startDate: day(2) }, { name: "计划员", role: "生产计划" });
  assert.throws(
    () => apply(s1, { type: "packIssue", planIds: ["PP-2"], deductStock: true }, { name: "仓管员", role: "仓库" }, { bomRows }),
    /库存不足/,
  );
  apply(
    s1,
    { type: "packIssue", planIds: ["PP-2"], deductStock: true, allowShortage: true },
    { name: "仓管员", role: "仓库" },
    { bomRows },
  );
  assert.equal(s1.items.find((i) => i.sku === "CTN-1").stock, 0);
  assert.equal(analyze(s1, bomRows).plans.find((p) => p.id === "PP-2").packStatus, "已配料");

  // 5. PDA 包装领料单流程：下发 -> 待拣料 -> 取消重置 -> 重新下发 -> 全部拣完自动标识已配料
  const s2 = blank();
  s2.packMaterials = materials;
  s2.items.push(
    { site: "主仓", sku: "AF-1", name: "灯具A", stock: 0, lead: 0, bom: [] },
    { site: "主仓", sku: "CTN-1", name: "纸箱", stock: 10, lead: 7, bom: [] },
    { site: "主仓", sku: "EPE-1", name: "珍珠棉", stock: 30, lead: 7, bom: [] },
    { site: "主仓", sku: "TAPE-1", name: "封箱胶带", stock: 10, lead: 7, bom: [] },
    { site: "主仓", sku: "LBL-1", name: "外箱标签", stock: 500, lead: 7, bom: [] },
  );
  s2.whLocations.push({ id: "LOC-P1", site: "主仓", zone: "包材区", code: "P-01", type: "原料位", capacity: 0, active: true, note: "" });
  for (const [sku, qty] of [["CTN-1", 10], ["EPE-1", 30], ["TAPE-1", 10], ["LBL-1", 500]]) {
    s2.whStocks.push({ site: "主仓", locId: "LOC-P1", sku, qty, batchNo: "", updatedAt: "" });
  }
  apply(s2, { type: "plan", id: "PP-A", project: "X1", productName: "灯具A", sku: "AF-1", site: "主仓", qty: 100, startDate: day(1) }, { name: "计划员", role: "生产计划" });
  apply(s2, { type: "plan", id: "PP-B", project: "X1", productName: "灯具A", sku: "AF-1", site: "主仓", qty: 50, startDate: day(2) }, { name: "计划员", role: "生产计划" });

  apply(
    s2,
    { type: "whPickCreate", scope: "packaging", id: "PK-PACK-1", planIds: ["PP-A", "PP-B"] },
    { name: "计划员", role: "生产计划" },
    { bomRows },
  );
  assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-A").packStatus, "待拣料");
  assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-B").packStatus, "待拣料");

  // 取消后恢复待配料
  apply(s2, { type: "whPickCancel", taskId: "PK-PACK-1" }, { name: "计划员", role: "生产计划" });
  assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-A").packStatus, "待配料");

  // 重新下发并逐项完成拣料（含小数胶带 2.0833 M）
  apply(
    s2,
    { type: "whPickCreate", scope: "packaging", id: "PK-PACK-2", planIds: ["PP-A", "PP-B"] },
    { name: "计划员", role: "生产计划" },
    { bomRows },
  );
  const task = s2.whPickTasks.find((t) => t.id === "PK-PACK-2");
  assert.equal(task.category, "packaging");
  assert.equal(task.items.length, 2);
  for (let i = 0; i < task.items.length; i++) {
    const line = task.items[i];
    apply(
      s2,
      { type: "whPickDo", taskId: task.id, lineId: line.lineId, locId: "LOC-P1", qty: line.needQty },
      { name: "PDA仓管", role: "仓库" },
    );
    if (i < task.items.length - 1) {
      assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-A").packStatus, "待拣料");
    }
  }
  assert.equal(task.status, "已完成");
  assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-A").packStatus, "已配料");
  assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-B").packStatus, "已配料");
  assert.equal(analyze(s2, bomRows).plans.find((p) => p.id === "PP-A").packedBy, "PDA仓管");
  assert.equal(s2.items.find((i) => i.sku === "TAPE-1").stock, 10);
  assert.equal(s2.items.find(i => i.sku === "LBL-1").stock, 500);
});

test("生产计划矩阵快捷修改：拖拽改期、变更数量（不低于已完工）、默认备注与重置待配料", () => {
  const s = blank();
  apply(
    s,
    { type: "plan", id: "PP-MX-1", project: "X1", productName: "灯具A", sku: "AF-1", site: "主仓", qty: 500, startDate: day(1) },
    { name: "计划员", role: "生产计划" },
  );
  s.plans[0].done = 200;
  s.plans[0].packStatus = "已配料";
  s.plans[0].packRef = "PG-OLD";

  // 1. 拖拽仅改期（不传 ref 使用默认备注）
  apply(s, { type: "revise", id: "PP-MX-1", startDate: day(3) }, { name: "计划员", role: "生产计划" });
  assert.equal(s.plans[0].startDate, day(3));
  assert.equal(s.plans[0].qty, 500);
  assert.equal(s.plans[0].packStatus, "已配料");
  assert.match(s.logs[0].note, /开工日/);

  // 2. 拒绝数量低于已完工数量
  assert.throws(
    () => apply(s, { type: "revise", id: "PP-MX-1", qty: 150 }, { name: "计划员", role: "生产计划" }),
    /200/,
  );

  // 3. 拒绝无任何变更
  assert.throws(
    () => apply(s, { type: "revise", id: "PP-MX-1", startDate: day(3), qty: 500 }, { name: "计划员", role: "生产计划" }),
    /未作任何变更/,
  );

  // 4. 同时改期+改数量并重置待配料
  apply(
    s,
    { type: "revise", id: "PP-MX-1", startDate: day(4), qty: 640, resetPackStatus: true, ref: "客户加单" },
    { name: "计划员", role: "生产计划" },
  );
  assert.equal(s.plans[0].startDate, day(4));
  assert.equal(s.plans[0].due, day(4));
  assert.equal(s.plans[0].qty, 640);
  assert.equal(s.plans[0].packStatus, "");
  assert.equal(s.plans[0].packRef, "");
  assert.match(s.logs[0].note, /数量 500 → 640/);
  assert.match(s.logs[0].note, /已重置为待配料/);
});




const warehouseUser = { name: "仓管", role: "仓库" };
function returnFixture() {
  const s = fixture();
  for (const [id, qty] of [["W1", 60], ["W2", 40]]) {
    s.whLocations.push({ site: "一厂", id, code: id, capacity: 100, active: true });
    s.whStocks.push({ site: "一厂", locId: id, sku: "X", batchNo: id + "-批", qty });
  }
  return s;
}
function receipt(doc, qty, lotIndex = 0, locId) {
  return {
    type: "whReturn", ref: "计划减量", rows: [{ docId: doc.id, lotIndex, qty, locId }],
  };
}

test("部分拣料先取消，退料不能超退、跨仓、超容或越权，整单失败不入账", () => {
  const s = returnFixture();
  apply(s, { type: "whPickCreate", planId: "A", id: "PK" });
  apply(s, { type: "whPickDo", taskId: "PK", lineId: "L1", qty: 30 });
  const doc = s.whDocs[0];
  const action = receipt(doc, 12);
  assert.throws(() => apply(s, action), /取消/);
  assert.throws(() => apply(s, { type: "revise", id: "A", qty: 10 }), /取消/);
  apply(s, { type: "whPickCancel", taskId: "PK" });
  apply(s, { type: "revise", id: "A", qty: 10 });
  assert.equal(s.items[2].stock, 70);
  assert.throws(() => apply(s, action, { role: "生产计划" }), /权限/);
  assert.throws(() => apply(s, action, { role: "只读" }), /权限/);
  s.whLocations.push({ site: "二厂", id: "W3", capacity: 0, active: true });
  s.whLocations[1].capacity = 45;
  const before = structuredClone(s);
  for (const qty of [0, -1, 0.00001, NaN, 31, "1"]) assert.throws(() => apply(s, receipt(doc, qty)));
  assert.throws(() => apply(s, receipt(doc, 1, 0, "W3")), /原仓库/);
  assert.throws(() => apply(s, receipt(doc, 6, 0, "W2")), /容量/);
  assert.throws(() => apply(s, { ...action, rows: [...action.rows, ...action.rows] }), /重复/);
  assert.throws(() => apply(s, { ...action, ref: " " }), /必填/);
  assert.throws(() => apply(s, receipt(doc, 2, 5)), /不存在/);
  assert.deepEqual(s, before);
  apply(s, action, warehouseUser);
  assert.equal(s.items[2].stock, 82);
  assert.equal(s.whStocks[0].qty, 42);
  assert.equal(s.whDocs[0].sourceDocId, doc.id);
  assert.equal(s.whDocs[0].operator, "仓管");
  assert.equal(s.whDocs[0].note, "计划减量");
  assert.equal(s.logs[0].type, "whReturn");
  assert.throws(() => apply(s, receipt(s.whDocs[0], 1)), /不存在/);
  assert.throws(() => apply(s, receipt(doc, 19)), /超过可退/);
  apply(s, { type: "whPickCreate", planId: "A" });
  assert.equal(s.whPickTasks[0].items[0].needQty, 2);
});

test("生产领料完工按净领料冲抵，已消耗部分不可重复退回", () => {
  const s = returnFixture();
  apply(s, { type: "whPickCreate", planId: "A", id: "PK" });
  for (const [locId, qty] of [["W1", 60], ["W2", 20]])
    apply(s, { type: "whPickDo", taskId: "PK", lineId: "L1", locId, qty });
  const [latest, first] = s.whDocs;
  assert.equal(analyze(s).plans[0].ready, 40);
  apply(s, { type: "finish", id: "A", qty: 25, ref: "入库" });
  assert.equal(s.items[2].stock, 20);
  assert.throws(() => apply(s, receipt(first, 11)), /可退数量 10/);
  apply(s, { type: "revise", id: "A", qty: 25 });
  apply(s, { ...receipt(first, 10), rows: [...receipt(first, 10).rows, ...receipt(latest, 20).rows] });
  assert.equal(s.items[2].stock, 50);
  assert.equal(s.whStocks.find((w) => w.batchNo === "W1-批").qty, 10);
  assert.equal(s.whStocks.find((w) => w.batchNo === "W2-批").qty, 40);
  assert.throws(() => apply(s, receipt(latest, 1)), /可退数量 0/);
});

test("合并包装发料按计划和批次退回，保留在用余料，只补发差额", () => {
  for (const mode of ["direct", "pick"]) {
    const s = returnFixture();
    s.packMaterials = [{ code: "X", active: true, site: "一厂" }];
    for (const p of s.plans) p.qty = 20;
    if (mode === "direct") {
      apply(s, { type: "packIssue", planIds: ["A", "B"] });
    } else {
      apply(s, { type: "whPickCreate", id: "PK", scope: "packaging", planIds: ["A", "B"] });
      for (const qty of [10, 50, 20])
        apply(s, { type: "whPickDo", taskId: "PK", lineId: "L1", locId: qty === 20 ? "W2" : "W1", qty });
    }
    const plans = () => analyze(s).plans;
    assert.deepEqual(plans().map((p) => p.parts[0].issued), [40, 40]);
    apply(s, { type: "revise", id: "B", qty: 15 });
    const r = plans()[1].issues.find((r) => r.locId === "W2");
    apply(s, receipt(r.doc, 10, r.index));
    assert.equal(plans()[1].packStatus, "已配料");
    apply(s, receipt(r.doc, 1.2222, r.index, "W1"));
    assert.equal(s.whStocks.find((w) => w.locId === "W1" && w.batchNo === "W2-批").qty, 1.2222);
    assert.deepEqual(plans().map((p) => p.packStatus), ["已配料", "待配料"]);
    assert.equal(plans()[1].parts[0].packToIssue, 1.2222);
    apply(s, { type: "packIssue", planIds: ["B"] });
    assert.equal(s.whDocs[0].qty, 1.2222);
    assert.equal(s.items[2].stock, 30);
    assert.deepEqual(plans().map((p) => p.parts[0].issued), [40, 30]);
  }
});

test("包装退料只认实扣库存，兼容未上架及旧出库流水", () => {
  const s = fixture();
  s.packMaterials = [{ code: "X", active: true, site: "一厂" }];
  s.items[2].stock = 7;
  apply(s, { type: "packIssue", planIds: ["A"], deductStock: false });
  assert.equal(analyze(s).plans[0].issues.length, 0);
  apply(s, { type: "revise", id: "A", resetPackStatus: true });
  apply(s, { type: "packIssue", planIds: ["A"], allowShortage: true });
  const doc = s.whDocs[0];
  assert.throws(() => apply(s, receipt(doc, 8)), /可退数量 7/);
  delete doc.lots;
  doc.planId = "A,B";
  assert.equal(analyze(s).plans[1].sharedIssue, true);
  apply(s, receipt(doc, 7));
  assert.equal(s.items[2].stock, 7);
  assert.equal(s.whStocks.length, 0);
  assert.equal(analyze(s).plans[0].packStatus, "待配料");
  assert.throws(() => apply(s, receipt(doc, 1)), /超过可退/);
});

test("历史合并单退回一部分后，仓库可核对留用归属且不重复入库", () => {
  const s = returnFixture();
  apply(s, { type: "whOutbound", bizType: "生产领料", sku: "X", qty: 40, ref: "领料", locId: "W1" });
  const doc = s.whDocs[0];
  delete doc.lots;
  doc.bizType = "包装发料";
  doc.planId = "A,B";
  apply(s, receipt(doc, 10));
  const split = { type: "whIssueSplit", id: doc.id, lotIndex: 0, ref: "现场复核", quantities: [10,20] };
  assert.throws(() => apply(s, split, { role: "生产计划" }), /权限/);
  assert.throws(() => apply(s, { ...split, quantities: [15,20] }), /合计/);
  apply(s, split, warehouseUser);
  assert.throws(() => apply(s, split), /没有待核对/);
  assert.equal(s.items[2].stock, 70);
  assert.deepEqual(analyze(s).plans.map((p) => p.parts[0].issued), [10, 20]);
  assert.throws(() => apply(s, receipt(doc, 1)), /可退数量 0/);
  apply(s, { type: "finish", id: "A", qty: 5, ref: "完工" });
  assert.equal(s.items[2].stock, 70);
  apply(s, receipt(doc, 20, 2));
  assert.equal(s.items[2].stock, 90);
});

test("包材库独立于成品仓，停用后不再配料或下发任务", () => {
  const s = blank();
  const code = "TEST-PAD";
  apply(s, { type: "packMaterial", op: "create", code, name: "垫板" });
  assert.equal(s.packMaterials[0].site, "包材库");
  s.items.push(
    { site:"成品仓", sku:code, name:"垫板", stock:100, bom:[] },
    { site:"包材库", sku:code, name:"垫板", stock:20, bom:[] }
  );
  const plan = { id:"TEST", project:"P", sku:"A", site:"成品仓", qty:3, done:0, startDate:day() };
  s.plans.push(plan);
  const bomRows = [{project:"P",sku:"A",product_name:"产品",component_sku:code,component_name:"垫板",numerator:1,denominator:1}];
  const issue = {type:"packIssue",planIds:[plan.id]};
  const pick = {type:"whPickCreate",scope:"packaging",planIds:[plan.id]};
  const picked = structuredClone(s);
  apply(picked, pick, undefined, {bomRows});
  assert.equal(picked.whPickTasks[0].site, "包材库");
  apply(s, {type:"packMaterial",op:"status",codes:[code],active:false});
  assert.equal(analyze(s,bomRows).plans[0].packPartCount,0);
  for (const action of [issue,pick])
    assert.throws(()=>apply(s,action,undefined,{bomRows}),/未匹配启用/);
  apply(s, {type:"packMaterial",op:"status",codes:[code],active:true});
  apply(s,issue,undefined,{bomRows});
  assert.equal(s.items[0].stock,100);
  assert.equal(s.items[1].stock,17);
});

const cancelA = { type: "cancelPlan", id: "A", ref: "客户撤单" };
const planner = { role: "生产计划", name: "计划员" };

test("取消剩余生产数量，保留完工、发料记录并释放预占", () => {
  const s = fixture();
  apply(s, { type: "finish", id: "A", qty: 12, ref: "RK" });
  Object.assign(s.plans[0], { packStatus: "已配料", packRef: "PG1" });
  const before = structuredClone(s.items);
  apply(s, cancelA, planner);
  const [a, b] = analyze(s).plans;
  assert.equal(a.qty, 40);
  assert.equal(a.done, 12);
  assert.equal(a.cancelledQty, 28);
  assert.equal(a.left, 0);
  assert.equal(a.ready, 0);
  assert.deepEqual(a.parts, []);
  assert.equal(b.ready, 38);
  assert.deepEqual(s.items, before);
  assert.equal(a.packRef, "PG1");
  assert.equal(a.cancelledBy, planner.name);
  assert.ok(Date.parse(a.cancelledAt));
  assert.equal(a.cancelReason, cancelA.ref);
  assert.equal(s.logs[0].qty, 28);
  for (const action of [
    cancelA, { type:"revise", id:"A", qty:45 },
    { type:"finish", id:"A", qty:1, ref:"RK" },
    { type:"whPickCreate", planId:"A" },
    { type:"whPickCreate", scope:"packaging", planIds:["A"] },
    { type:"packIssue", planIds:["A"], force:true },
  ]) assert.throws(() => apply(s, action), /取消|完工/);
});

test("生产计划取消校验岗位、原因、完工状态", () => {
  const s = fixture();
  for (const role of ["仓库","只读","交付计划","技术","物料计划"])
    assert.throws(() => apply(s, cancelA, {role}), /权限/);
  assert.throws(() => apply(s, {...cancelA, ref:" "}), /必填/);
  apply(s, { type:"finish", id:"A", qty:40, ref:"RK" });
  assert.throws(() => apply(s, cancelA), /已完工/);
  assert.equal(s.plans[0].cancelledAt, undefined);
});

test("合并或部分拣料时阻止取消，单计划未拣任务随计划撤销", () => {
  const s = fixture();
  apply(s, {type:"whPickCreate", planId:"A", id:"P1"});
  s.whPickTasks.push({id:"P2", planId:"A", planIds:["A","B"], category:"packaging",
    status:"待拣料", items:[{pickedQty:0}]});
  assert.throws(() => apply(s, cancelA, planner), /P2/);
  assert.equal(s.whPickTasks[0].status, "待拣料");
  s.whPickTasks[1].planIds = ["A"];
  s.whPickTasks[1].items[0].pickedQty = 1;
  assert.throws(() => apply(s, cancelA, planner), /P2/);
  s.whPickTasks[1].items[0].pickedQty = 0;
  Object.assign(s.plans[0], {packStatus:"待拣料", packTaskId:"P2"});
  apply(s, cancelA, planner);
  assert.deepEqual(s.plans[0].cancelledTaskIds, ["P1","P2"]);
  assert.ok(s.whPickTasks.every(t => t.status === "已取消"));
  assert.equal(s.plans[0].packTaskId, "");
  assert.throws(() => apply(s, {type:"whPickDo", taskId:"P1", lineId:"L1"}), /已结束/);
});

test("重复用量预警仅比较同一产品 BOM 的有效行，保留分段用量", () => {
  const row = { project:"Project-A", sku:"SKU-A", customer_code:"CUSTOMER-A",
    component_sku:"TEST-TRAY", component_name:"吸塑托盘", unit:"Pcs",
    numerator:0.1, denominator:1, seq:29 };
  const retained = { ...row, seq:30, numerator:0.0111111111111111 };
  const others = [{...row, project:"other"}, {...row, sku:"other"},
    {...row, customer_code:"other"}, {...row, numerator:0}, {...row, component_sku:""}];
  const clean = buildProductBomCatalog([retained,...others]);
  assert.ok(clean.products.every(p => p.duplicates.size === 0));
  const plan = {...row, id:"PP-TEST", qty:3600, done:0};
  const pack = [{code:row.component_sku, active:true}];
  assert.equal(calculatePackagingForPlans(clean,[plan],pack).totals[0].need,40);
  const duplicate = buildProductBomCatalog([row, {...retained, component_sku:" test-tray "}]);
  const g = duplicate.products[0].duplicates.get(row.component_sku);
  assert.equal(g.label,"用量不同");
  assert.deepEqual(g.entries.map(r=>r.seq), [29,30]);
  assert.equal(calculatePackagingForPlans(duplicate,[plan],pack).totals[0].need,400);
  const label = change => buildProductBomCatalog([row,{...row,...change}])
    .products[0].duplicates.get(row.component_sku).label;
  assert.equal(label({numerator:1,denominator:10}),"用量相同");
  assert.equal(label({unit:"M"}),"单位不同");
});

test("批量排产按产品和日期生成独立计划，每批只更新一次版本", () => {
  const s = blank();
  const rows = [day(), day(1)].flatMap(startDate => ["A","B"].map(sku => ({
    project:"项目", productName:"产品"+sku, sku, startDate,
    qty:sku === "A" ? 100 : 200, customerCode:"客户"+sku, site:"成品仓",
  })));
  apply(s, {type:"planBatch",rows}, planner);
  assert.equal(s.version,1);
  assert.equal(new Set(s.plans.map(p => p.id)).size,4);
  assert.deepEqual(s.plans.map(({sku,startDate,qty})=>[sku,startDate,qty]),
    rows.map(({sku,startDate,qty})=>[sku,startDate,qty]));
  assert.equal(s.plans.reduce((n,p)=>n+p.qty,0),600);
  assert.ok(s.plans.every(p=>p.owner===planner.name && p.done===0 &&
    p.customerCode==="客户"+p.sku && s.logs.some(l=>l.ref===p.id)));
  apply(s,{type:"cancelPlan",id:s.plans[0].id,ref:"撤单"},planner);
  assert.equal(s.plans.filter(p => !p.cancelledAt).length,3);
});

test("批量排产权限制约及整批回滚，重复计划和无效日期均不写入", () => {
  const s = fixture();
  const before = structuredClone(s);
  const row = {project:"P",productName:"灯",sku:"C",qty:20,startDate:day()};
  for (const rows of [[], [row,row], [row,{...row,sku:"D",qty:0}],
    [row,{...row,startDate:"2026-02-30"}], Array(201).fill(row)]) {
    assert.throws(()=>apply(s,{type:"planBatch",rows},planner));
    assert.deepEqual(s,before);
  }
  for (const role of ["只读","仓库","物料计划","技术","交付计划"])
    assert.throws(()=>apply(s,{type:"planBatch",rows:[row]},{role}),/权限/);
  assert.deepEqual(s,before);
});

test("计划取消后从独立包材库退料，保留原单和其他计划的留用量", () => {
  const s = fixture();
  const options = { bomRows: ["A", "B"].map((sku) => ({
    project: "一厂", sku, product_name: sku, component_sku: "X",
    component_name: "包材", numerator: 1, denominator: 1,
  })) };
  s.packMaterials = [{ code: "X", active: true, site: "包材库" }];
  s.items.push({ site: "包材库", sku: "X", name: "包材", stock: 100, bom: [] });
  apply(s, { type: "packIssue", planIds: ["A", "B"], ref: "发料001" }, warehouseUser, options);
  const doc = s.whDocs[0];
  assert.equal(doc.site, "包材库");
  apply(s, cancelA, planner);
  assert.equal(s.items[3].stock, 20);
  apply(s, receipt(doc, 40), warehouseUser, options);
  assert.equal(s.items[3].stock, 60);
  assert.equal(s.items[2].stock, 100);
  const [a, b] = analyze(s, options.bomRows).plans;
  assert.equal(a.packRef, "发料001");
  assert.equal(a.issues[0].remaining, 0);
  assert.equal(b.parts[0].issued, 40);
  assert.equal(b.parts[0].packToIssue, 0);
  apply(s, { type: "finish", id: "B", qty: 40, ref: "完工" }, warehouseUser, options);
  assert.equal(s.items[3].stock, 60);
  assert.equal(s.items[2].stock, 100);
});
