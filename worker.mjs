import { columns as packagingColumns } from "./packaging.mjs";
import { DurableObject } from "cloudflare:workers";
import { enabled, pull } from "./kingdee.mjs";
import { recordInventory, blank, sample, apply } from "./domain.mjs";
import { login, session } from "./auth.mjs";
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, content TEXT)",
    );
    this.sql.exec(`CREATE TABLE IF NOT EXISTS packaging_lines (
      source_row INTEGER PRIMARY KEY,
      project TEXT, customer_code TEXT, sku TEXT, product_name TEXT,
      package_code TEXT, package_name TEXT, category TEXT, spec TEXT,
      capacity REAL CHECK(capacity > 0), usage REAL CHECK(usage >= 0)
    )`);
  }
  replacePackaging(sheet) {
    this.sql.exec("DELETE FROM packaging_lines");
    // Keep duplicate and empty source rows so validation points back to Excel.
    this.sql.exec(
      `INSERT INTO packaging_lines
      (source_row, project, customer_code, sku, product_name, package_code,
       package_name, category, spec, capacity, usage)
      SELECT key + 2, value ->> 0, value ->> 1, value ->> 2, value ->> 3,
             value ->> 4, value ->> 5, value ->> 6, value ->> 7,
             value ->> 8, value ->> 9 FROM json_each(?)`,
      JSON.stringify(
        sheet
          .slice(1)
          .map((row) =>
            row.every((v) => v == null || v === "") ? [] : row.slice(0, 10),
          ),
      ),
    );
  }
  readLedger() {
    const chunks = this.sql
      .exec("SELECT content FROM ledger ORDER BY id")
      .toArray();
    let s = chunks.length
      ? JSON.parse(chunks.map((c) => c.content).join(""))
      : this.env.DEMO === "yes"
        ? sample()
        : blank();
    // Move older inline catalogs once, atomically with the ledger rewrite.
    if (s.packaging) this.save(s, true);
    const rows = this.sql
      .exec(
        `SELECT project, customer_code, sku, product_name,
      package_code, package_name, category, spec, capacity, usage
      FROM packaging_lines ORDER BY source_row`,
      )
      .raw();
    const sheet = [packagingColumns, ...rows];
    if (sheet.length > 1) s.packaging = sheet;
    return { s, empty: !chunks.length };
  }
  load(user, a) {
    const { s, empty } = this.readLedger();
    if (a) {
      if (a.version !== s.version)
        return reply({ error: "数据已更新，请刷新后重新操作" }, 409);
      try {
        apply(s, a, user);
      } catch (e) {
        return reply({ error: e.message }, 400);
      }
    }
    if (a || empty) this.save(s, a?.type === "packaging");
    return reply({
      ...s,
      user,
      demo: this.env.DEMO === "yes",
      autoSync: enabled(this.env),
    });
  }
  async syncInventory() {
    let snapshot;
    try {
      snapshot = await pull(this.env);
    } catch {
      this.saveFailure("网关请求失败，请检查连接和授权");
      throw Error("金蝶网关请求失败");
    }
    if (!snapshot) return;
    // Read after I/O so concurrent user edits are preserved.
    const { s } = this.readLedger();
    try {
      recordInventory(s, snapshot, "API", "金蝶定时同步");
    } catch {
      this.saveFailure("库存校验失败，请检查仓库、编码、时间和数量");
      throw Error("金蝶库存校验失败");
    }
    s.lastPull = {
      time: Date.now(),
      asOf: snapshot.asOf,
      count: snapshot.rows.length,
    };
    this.save(s);
  }
  saveFailure(error) {
    const { s } = this.readLedger();
    s.lastPull = { time: Date.now(), error };
    this.save(s);
  }
  save({ packaging, ...ledger }, updatePackaging = false) {
    this.ctx.storage.transactionSync(() => {
      if (updatePackaging) this.replacePackaging(packaging);
      this.sql.exec("DELETE FROM ledger");
      const raw = JSON.stringify(ledger);
      for (let i = 0; i < raw.length;) {
        let end = Math.min(i + 200000, raw.length);
        if (/[\uD800-\uDBFF]/.test(raw[end - 1])) end--;
        this.sql.exec(
          "INSERT INTO ledger(content) VALUES(?)",
          raw.slice(i, end),
        );
        i = end;
      }
    });
  }
}
export default {
  async scheduled(event, env) {
    if (enabled(env)) await env.STORE.getByName("company-v2").syncInventory();
  },
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (!["/api", "/api/login", "/api/logout"].includes(path))
      return env.ASSETS.fetch(req);
    if (req.method !== "POST" && !(path === "/api" && req.method === "GET"))
      return reply({}, 405);
    let user = { name: "演示管理员", role: "管理员" };
    if (env.DEMO === "yes") {
      if (path !== "/api") return reply({}, 404);
    } else {
      if (!env.DB) return reply({ error: "未绑定 D1 用户数据库" }, 503);
      try {
        if (path === "/api/login") {
          const raw = await req.text();
          if (raw.length > 8192) return reply({ error: "提交内容过长" }, 413);
          let credentials;
          try {
            credentials = JSON.parse(raw);
          } catch {
            return reply({ error: "请求无效" }, 400);
          }
          const token = await login(env.DB, credentials, env.USERS);
          return token
            ? reply({ token })
            : reply({ error: "请核对用户名及密码" }, 401);
        }
        const logout = path === "/api/logout";
        user = await session(env.DB, req.headers.get("Authorization"), logout);
        if (logout) return reply({ ok: true });
        if (!user) return reply({ error: "请重新登录" }, 401);
      } catch {
        return reply(
          { error: "用户数据库暂不可用，请检查 D1 绑定和迁移" },
          503,
        );
      }
    }
    let a;
    if (req.method === "POST") {
      const raw = await req.text();
      if (raw.length > 1500000) return reply({ error: "提交内容过长" }, 413);
      try {
        a = JSON.parse(raw);
        if (!a?.type) throw Error();
      } catch {
        return reply({ error: "请求无效" }, 400);
      }
    }
    return env.STORE.getByName(
      env.DEMO === "yes" ? "demo-v2" : "company-v2",
    ).load(user, a);
  },
};
