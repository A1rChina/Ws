import {
  normalizeBomRow,
  normalizeDbRow,
  samplePackagingBom,
} from "./packaging.mjs";

const SELECT_COLS = `id, project, customer_code, sku, product_name, package_code,
  package_name, COALESCE(category, '') AS category, COALESCE(spec, '') AS spec,
  capacity, usage, COALESCE(updated_at, '') AS updated_at, COALESCE(updated_by, '') AS updated_by`;

function httpError(message, status = 400) {
  const err = Error(message);
  err.status = status;
  return err;
}

function mapDbError(err) {
  const msg = String(err?.message || "");
  if (msg.includes("UNIQUE constraint failed")) {
    return httpError(
      "同一产品方案下已存在相同包装编码（项目、客户编码、内部编码、包装编码重复）",
      409,
    );
  }
  if (msg.includes("CHECK constraint failed")) {
    return httpError(
      "字段校验未通过，请核对必填项、单箱包装数量（>0）和使用数量（>=0）",
      400,
    );
  }
  return err;
}

function parseId(raw) {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw httpError("记录编号无效", 400);
  return n;
}

function summarize(rows) {
  const projects = new Set();
  const products = new Set();
  const codes = new Set();
  const categories = new Set();
  for (const r of rows) {
    projects.add(r.project);
    products.add(JSON.stringify([r.project, r.customer_code, r.sku]));
    codes.add(r.package_code.toUpperCase());
    if (r.category) categories.add(r.category);
  }
  return {
    total: rows.length,
    projects: projects.size,
    products: products.size,
    packageCodes: codes.size,
    categories: [...categories].sort((a, b) => a.localeCompare(b, "zh-CN")),
  };
}

export async function listPackagingBomD1(db, { project = "", category = "", q = "" } = {}) {
  const where = [];
  const params = [];
  if (project) {
    where.push("trim(project) = ?");
    params.push(project.trim());
  }
  if (category) {
    where.push("trim(COALESCE(category, '')) = ?");
    params.push(category.trim());
  }
  if (q) {
    const like = `%${q.trim().toLowerCase()}%`;
    where.push(
      `(lower(project) LIKE ? OR lower(customer_code) LIKE ? OR lower(sku) LIKE ? OR lower(product_name) LIKE ? OR lower(package_code) LIKE ? OR lower(package_name) LIKE ? OR lower(COALESCE(spec, '')) LIKE ?)`,
    );
    params.push(like, like, like, like, like, like, like);
  }
  const sql =
    `SELECT ${SELECT_COLS} FROM packaging_bom` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    ` ORDER BY project, customer_code, sku, package_code, id`;
  const stmt = params.length ? db.prepare(sql).bind(...params) : db.prepare(sql);
  const { results } = await stmt.all();
  const rows = (results || []).map(normalizeDbRow);
  return { rows, summary: summarize(rows) };
}

export async function createPackagingBomD1(db, payload, user) {
  const row = normalizeBomRow(payload);
  const updatedBy = String(user?.name || "").slice(0, 128);
  try {
    const inserted = await db
      .prepare(
        `INSERT INTO packaging_bom
         (project, customer_code, sku, product_name, package_code, package_name,
          category, spec, capacity, usage, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
         RETURNING ${SELECT_COLS}`,
      )
      .bind(
        row.project,
        row.customer_code,
        row.sku,
        row.product_name,
        row.package_code,
        row.package_name,
        row.category,
        row.spec,
        row.capacity,
        row.usage,
        updatedBy,
      )
      .first();
    return { row: normalizeDbRow(inserted) };
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function updatePackagingBomD1(db, rawId, payload, user) {
  const id = parseId(rawId);
  const row = normalizeBomRow(payload);
  const updatedBy = String(user?.name || "").slice(0, 128);
  try {
    const updated = await db
      .prepare(
        `UPDATE packaging_bom SET
          project = ?, customer_code = ?, sku = ?, product_name = ?,
          package_code = ?, package_name = ?, category = ?, spec = ?,
          capacity = ?, usage = ?, updated_at = datetime('now'), updated_by = ?
         WHERE id = ?
         RETURNING ${SELECT_COLS}`,
      )
      .bind(
        row.project,
        row.customer_code,
        row.sku,
        row.product_name,
        row.package_code,
        row.package_name,
        row.category,
        row.spec,
        row.capacity,
        row.usage,
        updatedBy,
        id,
      )
      .first();
    if (!updated) throw httpError("包装 BOM 记录不存在或已被删除", 404);
    return { row: normalizeDbRow(updated) };
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function deletePackagingBomD1(db, rawId) {
  const id = parseId(rawId);
  const result = await db
    .prepare("DELETE FROM packaging_bom WHERE id = ?")
    .bind(id)
    .run();
  if (!result.meta?.changes)
    throw httpError("包装 BOM 记录不存在或已被删除", 404);
  return { ok: true, id };
}

export async function batchDeletePackagingBomD1(db, rawIds) {
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 500)
    throw httpError("每次请选择 1 至 500 条记录", 400);
  const ids = [...new Set(rawIds.map(parseId))];
  let deleted = 0;
  // Stay well under D1's 100 bound parameters per query.
  for (let i = 0; i < ids.length; i += 80) {
    const slice = ids.slice(i, i + 80);
    const placeholders = slice.map(() => "?").join(",");
    const res = await db
      .prepare(`DELETE FROM packaging_bom WHERE id IN (${placeholders})`)
      .bind(...slice)
      .run();
    deleted += res.meta?.changes || 0;
  }
  return { ok: true, deleted };
}

/**
 * Durable Object SQLite storage used strictly in DEMO mode so `npm run dev`
 * works end-to-end with CRUD without requiring D1 migrations.
 */
export function ensureDemoPackagingTable(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS demo_packaging_bom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project TEXT NOT NULL CHECK(length(trim(project)) > 0),
    customer_code TEXT NOT NULL CHECK(length(trim(customer_code)) > 0),
    sku TEXT NOT NULL CHECK(length(trim(sku)) > 0),
    product_name TEXT NOT NULL CHECK(length(trim(product_name)) > 0),
    package_code TEXT NOT NULL CHECK(length(trim(package_code)) > 0),
    package_name TEXT NOT NULL CHECK(length(trim(package_name)) > 0),
    category TEXT DEFAULT '',
    spec TEXT DEFAULT '',
    capacity REAL NOT NULL CHECK(capacity > 0),
    usage REAL NOT NULL CHECK(usage >= 0),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by TEXT NOT NULL DEFAULT ''
  )`);
  sql.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_demo_packaging_bom_unique
    ON demo_packaging_bom(project, customer_code, sku, upper(package_code))`);
  const seeded = sql
    .exec("SELECT COUNT(*) AS n FROM demo_packaging_bom")
    .one().n;
  if (!seeded) {
    for (const r of samplePackagingBom()) {
      sql.exec(
        `INSERT OR IGNORE INTO demo_packaging_bom
         (project, customer_code, sku, product_name, package_code, package_name,
          category, spec, capacity, usage, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        r.project,
        r.customer_code,
        r.sku,
        r.product_name,
        r.package_code,
        r.package_name,
        r.category,
        r.spec,
        r.capacity,
        r.usage,
        r.updated_at,
        r.updated_by,
      );
    }
  }
}

export function handleDemoPackagingSql(sql, op, payload, user) {
  ensureDemoPackagingTable(sql);
  const readAll = () =>
    sql
      .exec(
        `SELECT ${SELECT_COLS} FROM demo_packaging_bom
         ORDER BY project, customer_code, sku, package_code, id`,
      )
      .toArray()
      .map(normalizeDbRow);

  if (op === "list") {
    const rows = readAll();
    return { rows, summary: summarize(rows) };
  }
  const updatedBy = String(user?.name || "").slice(0, 128);
  if (op === "create") {
    const row = normalizeBomRow(payload);
    try {
      const inserted = sql
        .exec(
          `INSERT INTO demo_packaging_bom
           (project, customer_code, sku, product_name, package_code, package_name,
            category, spec, capacity, usage, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
           RETURNING ${SELECT_COLS}`,
          row.project,
          row.customer_code,
          row.sku,
          row.product_name,
          row.package_code,
          row.package_name,
          row.category,
          row.spec,
          row.capacity,
          row.usage,
          updatedBy,
        )
        .one();
      return { row: normalizeDbRow(inserted) };
    } catch (err) {
      throw mapDbError(err);
    }
  }
  if (op === "update") {
    const id = parseId(payload?.id);
    const row = normalizeBomRow(payload);
    try {
      const rows = sql
        .exec(
          `UPDATE demo_packaging_bom SET
            project = ?, customer_code = ?, sku = ?, product_name = ?,
            package_code = ?, package_name = ?, category = ?, spec = ?,
            capacity = ?, usage = ?, updated_at = datetime('now'), updated_by = ?
           WHERE id = ?
           RETURNING ${SELECT_COLS}`,
          row.project,
          row.customer_code,
          row.sku,
          row.product_name,
          row.package_code,
          row.package_name,
          row.category,
          row.spec,
          row.capacity,
          row.usage,
          updatedBy,
          id,
        )
        .toArray();
      if (!rows.length) throw httpError("包装 BOM 记录不存在或已被删除", 404);
      return { row: normalizeDbRow(rows[0]) };
    } catch (err) {
      throw mapDbError(err);
    }
  }
  if (op === "delete") {
    const id = parseId(payload?.id);
    const deleted = sql
      .exec("DELETE FROM demo_packaging_bom WHERE id = ? RETURNING id", id)
      .toArray();
    if (!deleted.length)
      throw httpError("包装 BOM 记录不存在或已被删除", 404);
    return { ok: true, id };
  }
  if (op === "batchDelete") {
    const rawIds = payload?.ids;
    if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 500)
      throw httpError("每次请选择 1 至 500 条记录", 400);
    const ids = [...new Set(rawIds.map(parseId))];
    let deleted = 0;
    for (let i = 0; i < ids.length; i += 80) {
      const slice = ids.slice(i, i + 80);
      const placeholders = slice.map(() => "?").join(",");
      deleted += sql
        .exec(
          `DELETE FROM demo_packaging_bom WHERE id IN (${placeholders}) RETURNING id`,
          ...slice,
        )
        .toArray().length;
    }
    return { ok: true, deleted };
  }
  throw httpError("未知操作", 400);
}
