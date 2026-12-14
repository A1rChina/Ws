import { DurableObject } from "cloudflare:workers";
import { enabled, pull } from "./kingdee.mjs";
import { recordInventory, blank, sample, apply, rights } from "./domain.mjs";
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, content TEXT)",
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
    if (a || empty) this.save(s);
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
  save(s) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM ledger");
      const raw = JSON.stringify(s);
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
    if (new URL(req.url).pathname !== "/api") return env.ASSETS.fetch(req);
    if (!["GET", "POST"].includes(req.method)) return reply({}, 405);
    let user = { name: "演示管理员", role: "管理员" };
    if (env.DEMO !== "yes") {
      if (!env.USERS)
        return reply({ error: "请在 Workers 中配置 USERS 密钥" }, 503);
      const users = JSON.parse(env.USERS);
      const hash = (s) =>
        crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
      const token = await hash(req.headers.get("Authorization") || "");
      user = null;
      for (const { name, role, password } of users) {
        if (
          typeof password === "string" &&
          password.length >= 12 &&
          (role === "管理员" || Object.hasOwn(rights, role)) &&
          crypto.subtle.timingSafeEqual(
            token,
            await hash(
              "Bearer " + encodeURIComponent(JSON.stringify([name, password])),
            ),
          )
        )
          user = { name, role };
      }
      if (!user) return reply({ error: "请核对用户名及密码" }, 401);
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
