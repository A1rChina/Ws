import { DurableObject } from "cloudflare:workers";
import { enabled, pull } from "./kingdee.mjs";
import { recordInventory, blank, sample, apply, can } from "./domain.mjs";
import { login, session } from "./auth.mjs";
import {
  listPackagingBomD1,
  createPackagingBomD1,
  updatePackagingBomD1,
  deletePackagingBomD1,
  batchDeletePackagingBomD1,
  handleDemoPackagingSql,
} from "./packaging-db.mjs";
import {
  listProductBomD1,
  createProductBomD1,
  updateProductBomD1,
  deleteProductBomD1,
  batchDeleteProductBomD1,
  handleDemoProductBomSql,
} from "./product-bom-db.mjs";

const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readJson(req, limit = 65536) {
  const raw = await req.text();
  if (raw.length > limit) {
    const err = Error("提交内容过长");
    err.status = 413;
    throw err;
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    const err = Error("请求无效");
    err.status = 400;
    throw err;
  }
}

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
    const s = chunks.length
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
  demoPackaging(op, payload, user) {
    try {
      return reply(
        handleDemoPackagingSql(this.sql, op, payload, user),
        op === "create" ? 201 : 200,
      );
    } catch (e) {
      return reply({ error: e.message }, e.status || 400);
    }
  }
  demoProductBom(op, payload, user) {
    try {
      return reply(
        handleDemoProductBomSql(this.sql, op, payload, user),
        op === "create" ? 201 : 200,
      );
    } catch (e) {
      return reply({ error: e.message }, e.status || 400);
    }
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
  save(ledger) {
    const { packaging: _legacyPackaging, ...clean } = ledger;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM ledger");
      const raw = JSON.stringify(clean);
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

async function handlePackagingBom(req, env, user, url) {
  const path = url.pathname;
  const method = req.method;
  const idMatch = /^\/api\/packaging-bom\/(\d+)$/.exec(path);
  const isBase = path === "/api/packaging-bom";
  const isBatchDelete = path === "/api/packaging-bom/batch-delete";

  if (!isBase && !idMatch && !isBatchDelete) return reply({}, 404);

  const isRead = isBase && method === "GET";
  if (!isRead && !can(user.role, "packaging")) {
    return reply({ error: "当前岗位无包装 BOM 维护权限" }, 403);
  }

  // DEMO mode uses an isolated Durable Object SQLite table so local dev works without D1 migrations.
  if (env.DEMO === "yes") {
    const stub = env.STORE.getByName("demo-v2");
    try {
      if (isRead) return await stub.demoPackaging("list", null, user);
      if (isBase && method === "POST")
        return await stub.demoPackaging("create", await readJson(req), user);
      if (idMatch && method === "PUT")
        return await stub.demoPackaging(
          "update",
          { ...(await readJson(req)), id: idMatch[1] },
          user,
        );
      if (idMatch && method === "DELETE")
        return await stub.demoPackaging("delete", { id: idMatch[1] }, user);
      if (isBatchDelete && method === "POST")
        return await stub.demoPackaging(
          "batchDelete",
          await readJson(req),
          user,
        );
      return reply({}, 405);
    } catch (e) {
      return reply({ error: e.message }, e.status || 400);
    }
  }

  try {
    if (isRead) {
      return reply(
        await listPackagingBomD1(env.DB, {
          project: url.searchParams.get("project") || "",
          category: url.searchParams.get("category") || "",
          q: url.searchParams.get("q") || "",
        }),
      );
    }
    if (isBase && method === "POST") {
      return reply(
        await createPackagingBomD1(env.DB, await readJson(req), user),
        201,
      );
    }
    if (idMatch && method === "PUT") {
      return reply(
        await updatePackagingBomD1(
          env.DB,
          idMatch[1],
          await readJson(req),
          user,
        ),
      );
    }
    if (idMatch && method === "DELETE") {
      return reply(await deletePackagingBomD1(env.DB, idMatch[1]));
    }
    if (isBatchDelete && method === "POST") {
      const body = await readJson(req);
      return reply(await batchDeletePackagingBomD1(env.DB, body?.ids));
    }
    return reply({}, 405);
  } catch (e) {
    if (e.status) return reply({ error: e.message }, e.status);
    return reply(
      { error: "包装 BOM 数据库暂不可用，请检查 D1 绑定和 0005 迁移" },
      503,
    );
  }
}

async function handleProductBom(req, env, user, url) {
  const path = url.pathname;
  const method = req.method;
  const idMatch = /^\/api\/product-bom\/(\d+)$/.exec(path);
  const isBase = path === "/api/product-bom";
  const isBatchDelete = path === "/api/product-bom/batch-delete";

  if (!isBase && !idMatch && !isBatchDelete) return reply({}, 404);

  const isRead = isBase && method === "GET";
  if (!isRead && !can(user.role, "bom")) {
    return reply({ error: "当前岗位无产品 BOM 维护权限" }, 403);
  }

  if (env.DEMO === "yes") {
    const stub = env.STORE.getByName("demo-v2");
    try {
      if (isRead) return await stub.demoProductBom("list", null, user);
      if (isBase && method === "POST")
        return await stub.demoProductBom("create", await readJson(req), user);
      if (idMatch && method === "PUT")
        return await stub.demoProductBom(
          "update",
          { ...(await readJson(req)), id: idMatch[1] },
          user,
        );
      if (idMatch && method === "DELETE")
        return await stub.demoProductBom("delete", { id: idMatch[1] }, user);
      if (isBatchDelete && method === "POST")
        return await stub.demoProductBom(
          "batchDelete",
          await readJson(req),
          user,
        );
      return reply({}, 405);
    } catch (e) {
      return reply({ error: e.message }, e.status || 400);
    }
  }

  try {
    if (isRead) {
      return reply(
        await listProductBomD1(env.DB, {
          project: url.searchParams.get("project") || "",
          q: url.searchParams.get("q") || "",
        }),
      );
    }
    if (isBase && method === "POST") {
      return reply(
        await createProductBomD1(env.DB, await readJson(req), user),
        201,
      );
    }
    if (idMatch && method === "PUT") {
      return reply(
        await updateProductBomD1(
          env.DB,
          idMatch[1],
          await readJson(req),
          user,
        ),
      );
    }
    if (idMatch && method === "DELETE") {
      return reply(await deleteProductBomD1(env.DB, idMatch[1]));
    }
    if (isBatchDelete && method === "POST") {
      const body = await readJson(req);
      return reply(await batchDeleteProductBomD1(env.DB, body?.ids));
    }
    return reply({}, 405);
  } catch (e) {
    if (e.status) return reply({ error: e.message }, e.status);
    return reply(
      { error: "产品 BOM 数据库暂不可用，请检查 D1 绑定和 0006 迁移" },
      503,
    );
  }
}

export default {
  async scheduled(event, env) {
    if (enabled(env)) await env.STORE.getByName("company-v2").syncInventory();
  },
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    const isPackaging =
      path === "/api/packaging-bom" || path.startsWith("/api/packaging-bom/");
    const isProductBom =
      path === "/api/product-bom" || path.startsWith("/api/product-bom/");
    if (
      !["/api", "/api/login", "/api/logout"].includes(path) &&
      !isPackaging &&
      !isProductBom
    )
      return env.ASSETS.fetch(req);
    if (
      !isPackaging &&
      !isProductBom &&
      req.method !== "POST" &&
      !(path === "/api" && req.method === "GET")
    )
      return reply({}, 405);

    let user = { name: "演示管理员", role: "管理员" };
    if (env.DEMO === "yes") {
      if (path !== "/api" && !isPackaging && !isProductBom)
        return reply({}, 404);
    } else {
      if (!env.DB) return reply({ error: "未绑定 D1 数据库" }, 503);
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

    if (isPackaging) return handlePackagingBom(req, env, user, url);
    if (isProductBom) return handleProductBom(req, env, user, url);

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
