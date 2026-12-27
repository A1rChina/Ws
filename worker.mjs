import { initPackMaterials, readPackMaterials, writePackMaterials } from "./pack-materials-db.mjs";
import { DurableObject } from "cloudflare:workers";
import { enabled, pull } from "./kingdee.mjs";
import { recordInventory, blank, sample, apply, can } from "./domain.mjs";
import { login, session } from "./auth.mjs";
import {
  listProductBomD1,
  createProductBomD1,
  updateProductBomD1,
  deleteProductBomD1,
  batchDeleteProductBomD1,
  handleDemoProductBomSql,
} from "./product-bom-db.mjs";

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};
const encoder = new TextEncoder();

const reply = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...SECURITY_HEADERS },
  });

function withSecurityHeaders(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function readTextLimited(req, byteLimit = 65536) {
  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > byteLimit) {
    const err = Error("提交内容过长");
    err.status = 413;
    throw err;
  }
  const raw = await req.text();
  if (encoder.encode(raw).byteLength > byteLimit) {
    const err = Error("提交内容过长");
    err.status = 413;
    throw err;
  }
  return raw;
}

async function readJson(req, byteLimit = 65536) {
  const raw = await readTextLimited(req, byteLimit);
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const err = Error("请求无效");
    err.status = 400;
    throw err;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const err = Error("请求数据格式无效");
    err.status = 400;
    throw err;
  }
  return parsed;
}

const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 15;

function loginRateKey(req) {
  return (
    req.headers.get("CF-Connecting-IP") ||
    req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function isLoginBlocked(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (now > entry.resetAt) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(key) {
  const now = Date.now();
  if (loginAttempts.size > 1000) {
    for (const [k, v] of loginAttempts) {
      if (now > v.resetAt) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count++;
  }
}

export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.storage.transactionSync(() => initPackMaterials(this.sql));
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
  load(user, a, bomRows = null) {
    const { s, empty } = this.readLedger();
    const original = readPackMaterials(this.sql);
    s.packMaterials = original;
    if (a) {
      if (a.version !== s.version)
        return reply({ error: "数据已更新，请刷新后重新操作" }, 409);
      let resolvedBom = bomRows;
      if (
        !resolvedBom &&
        this.env.DEMO === "yes" &&
        (a.type === "finish" || a.type === "whPickCreate" || a.type === "packIssue")
      ) {
        try {
          resolvedBom = handleDemoProductBomSql(
            this.sql,
            "list",
            {},
            user,
          ).rows;
        } catch {
          resolvedBom = null;
        }
      }
      try {
        apply(s, a, user, { bomRows: resolvedBom });
      } catch (e) {
        return reply({ error: e.message }, 400);
      }
    }
    if (a || empty) {
      const changes = a?.type === "packMaterial"
        ? s.packMaterials.filter((row, i) => row !== original[i])
        : [];
      this.save(s, changes);
    }
    return reply({
      ...s,
      user,
      demo: this.env.DEMO === "yes",
      autoSync: enabled(this.env),
    });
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
  save(ledger, changes = []) {
    const { packMaterials: _catalog, packaging: _legacyPackaging, ...clean } = ledger;
    this.ctx.storage.transactionSync(() => {
      writePackMaterials(this.sql, changes);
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

async function handleProductBom(req, env, user, url) {
  const path = url.pathname;
  const method = req.method;
  // Treat /api/packaging-bom as an alias to the single unified product_bom table.
  const normalized = path.replace(/^\/api\/packaging-bom(?=\/|$)/, "/api/product-bom");
  const idMatch = /^\/api\/product-bom\/(\d+)$/.exec(normalized);
  const isBase = normalized === "/api/product-bom";
  const isBatchDelete = normalized === "/api/product-bom/batch-delete";

  if (!isBase && !idMatch && !isBatchDelete) return reply({}, 404);

  const isRead = isBase && method === "GET";
  if (!isRead && !can(user.role, "bom") && !can(user.role, "packaging")) {
    return reply({ error: "当前岗位无 BOM 维护权限" }, 403);
  }

  if (env.DEMO === "yes") {
    const stub = env.STORE.getByName("demo-v2");
    try {
      if (isRead)
        return await stub.demoProductBom(
          "list",
          {
            project: url.searchParams.get("project") || "",
            q: url.searchParams.get("q") || "",
          },
          user,
        );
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
      { error: "BOM 数据库暂不可用，请检查 D1 绑定和 0007 迁移" },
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
    const isBom =
      path === "/api/product-bom" ||
      path.startsWith("/api/product-bom/") ||
      path === "/api/packaging-bom" ||
      path.startsWith("/api/packaging-bom/");
    if (!["/api", "/api/login", "/api/logout"].includes(path) && !isBom)
      return withSecurityHeaders(await env.ASSETS.fetch(req));
    if (
      !isBom &&
      req.method !== "POST" &&
      !(path === "/api" && req.method === "GET")
    )
      return reply({}, 405);

    let user = { name: "演示管理员", role: "管理员" };
    if (env.DEMO === "yes") {
      if (path !== "/api" && !isBom) return reply({}, 404);
    } else {
      if (!env.DB) return reply({ error: "未绑定 D1 数据库" }, 503);
      try {
        if (path === "/api/login") {
          const ipKey = loginRateKey(req);
          if (isLoginBlocked(ipKey))
            return reply({ error: "登录尝试过于频繁，请 10 分钟后再试" }, 429);
          let credentials;
          try {
            credentials = await readJson(req, 8192);
          } catch (e) {
            return reply({ error: e.message || "请求无效" }, e.status || 400);
          }
          const token = await login(env.DB, credentials, env.USERS);
          if (token) {
            loginAttempts.delete(ipKey);
            return reply({ token });
          }
          recordLoginFailure(ipKey);
          return reply({ error: "请核对用户名及密码" }, 401);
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

    if (isBom) return handleProductBom(req, env, user, url);

    let a;
    if (req.method === "POST") {
      try {
        a = await readJson(req, 1500000);
        if (!a?.type) throw Error("请求无效");
      } catch (e) {
        return reply({ error: e.message || "请求无效" }, e.status || 400);
      }
    }
    let bomRows = null;
    if (
      env.DEMO !== "yes" &&
      env.DB &&
      a &&
      (a.type === "finish" || a.type === "whPickCreate" || a.type === "packIssue")
    ) {
      try {
        bomRows = (await listProductBomD1(env.DB)).rows;
      } catch {
        bomRows = null;
      }
    }
    return env.STORE.getByName(
      env.DEMO === "yes" ? "demo-v2" : "company-v2",
    ).load(user, a, bomRows);
  },
};
