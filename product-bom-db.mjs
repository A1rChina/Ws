import {
  normalizeProductBomRow,
  normalizeProductBomDbRow,
  sampleProductBom,
} from "./product-bom.mjs";

const SELECT_COLS = `id, seq, project, COALESCE(customer_code, '') AS customer_code,
  sku, product_name, COALESCE(site, '') AS site,
  COALESCE(component_sku, '') AS component_sku,
  COALESCE(component_name, '') AS component_name,
  COALESCE(spec, '') AS spec,
  COALESCE(material_attr, '') AS material_attr,
  COALESCE(unit, '') AS unit,
  numerator, denominator,
  COALESCE(note, '') AS note,
  COALESCE(updated_at, '') AS updated_at, COALESCE(updated_by, '') AS updated_by`;

function httpError(message, status = 400) {
  const err = Error(message);
  err.status = status;
  return err;
}

function mapDbError(err) {
  const msg = String(err?.message || "");
  if (msg.includes("CHECK constraint failed")) {
    return httpError(
      "字段校验未通过，请核对项目、产品编码、产品名称、分子用量（>=0）与分母用量（>0）",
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
  const components = new Set();
  let boxLines = 0;
  for (const r of rows) {
    projects.add(r.project);
    products.add(JSON.stringify([r.project, r.customer_code, r.sku]));
    if (r.component_sku) components.add(r.component_sku.toUpperCase());
    if (r.denominator > 1) boxLines++;
  }
  return {
    total: rows.length,
    projects: projects.size,
    products: products.size,
    components: components.size,
    boxLines,
  };
}

function escapeLike(str) {
  return String(str).replace(/[\\%_]/g, "\\$&");
}

export async function listProductBomD1(db, { project = "", q = "" } = {}) {
  const where = [];
  const params = [];
  if (project) {
    where.push("trim(project) = ?");
    params.push(project.trim());
  }
  if (q) {
    const like = `%${escapeLike(q.trim().toLowerCase())}%`;
    where.push(
      `(lower(project) LIKE ? ESCAPE '\\' OR lower(COALESCE(customer_code, '')) LIKE ? ESCAPE '\\' OR lower(sku) LIKE ? ESCAPE '\\' OR lower(product_name) LIKE ? ESCAPE '\\' OR lower(COALESCE(site, '')) LIKE ? ESCAPE '\\' OR lower(COALESCE(component_sku, '')) LIKE ? ESCAPE '\\' OR lower(COALESCE(component_name, '')) LIKE ? ESCAPE '\\' OR lower(COALESCE(spec, '')) LIKE ? ESCAPE '\\')`,
    );
    params.push(like, like, like, like, like, like, like, like);
  }
  const sql =
    `SELECT ${SELECT_COLS} FROM product_bom` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    ` ORDER BY project, sku, customer_code, seq, id`;
  const stmt = params.length ? db.prepare(sql).bind(...params) : db.prepare(sql);
  const { results } = await stmt.all();
  const rows = (results || []).map(normalizeProductBomDbRow);
  return { rows, summary: summarize(rows) };
}

export async function createProductBomD1(db, payload, user) {
  const row = normalizeProductBomRow(payload);
  const updatedBy = String(user?.name || "").slice(0, 128);
  try {
    const inserted = await db
      .prepare(
        `INSERT INTO product_bom
         (seq, project, customer_code, sku, product_name, site, component_sku,
          component_name, spec, material_attr, unit, numerator, denominator,
          note, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
         RETURNING ${SELECT_COLS}`,
      )
      .bind(
        row.seq,
        row.project,
        row.customer_code,
        row.sku,
        row.product_name,
        row.site,
        row.component_sku,
        row.component_name,
        row.spec,
        row.material_attr,
        row.unit,
        row.numerator,
        row.denominator,
        row.note,
        updatedBy,
      )
      .first();
    return { row: normalizeProductBomDbRow(inserted) };
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function updateProductBomD1(db, rawId, payload, user) {
  const id = parseId(rawId);
  const row = normalizeProductBomRow(payload);
  const updatedBy = String(user?.name || "").slice(0, 128);
  try {
    const updated = await db
      .prepare(
        `UPDATE product_bom SET
          seq = ?, project = ?, customer_code = ?, sku = ?, product_name = ?,
          site = ?, component_sku = ?, component_name = ?, spec = ?,
          material_attr = ?, unit = ?, numerator = ?, denominator = ?,
          note = ?, updated_at = datetime('now'), updated_by = ?
         WHERE id = ?
         RETURNING ${SELECT_COLS}`,
      )
      .bind(
        row.seq,
        row.project,
        row.customer_code,
        row.sku,
        row.product_name,
        row.site,
        row.component_sku,
        row.component_name,
        row.spec,
        row.material_attr,
        row.unit,
        row.numerator,
        row.denominator,
        row.note,
        updatedBy,
        id,
      )
      .first();
    if (!updated) throw httpError("BOM 记录不存在或已被删除", 404);
    return { row: normalizeProductBomDbRow(updated) };
  } catch (err) {
    throw mapDbError(err);
  }
}

export async function deleteProductBomD1(db, rawId) {
  const id = parseId(rawId);
  const result = await db
    .prepare("DELETE FROM product_bom WHERE id = ?")
    .bind(id)
    .run();
  if (!result.meta?.changes) throw httpError("BOM 记录不存在或已被删除", 404);
  return { ok: true, id };
}

export async function batchDeleteProductBomD1(db, rawIds) {
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 500)
    throw httpError("每次请选择 1 至 500 条记录", 400);
  const ids = [...new Set(rawIds.map(parseId))];
  const stmts = [];
  for (let i = 0; i < ids.length; i += 80) {
    const slice = ids.slice(i, i + 80);
    const placeholders = slice.map(() => "?").join(",");
    stmts.push(
      db
        .prepare(`DELETE FROM product_bom WHERE id IN (${placeholders})`)
        .bind(...slice),
    );
  }
  const results = await db.batch(stmts);
  const deleted = results.reduce((sum, res) => sum + (res?.meta?.changes || 0), 0);
  return { ok: true, deleted };
}

/**
 * Durable Object SQLite storage used strictly in DEMO mode.
 */
export function ensureDemoProductBomTable(sql) {
  const existingCols = sql
    .exec("PRAGMA table_info(demo_product_bom)")
    .toArray()
    .map((c) => c.name);
  if (existingCols.length && !existingCols.includes("numerator")) {
    sql.exec("DROP TABLE demo_product_bom");
  }
  sql.exec(`CREATE TABLE IF NOT EXISTS demo_product_bom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seq INTEGER NOT NULL DEFAULT 0,
    project TEXT NOT NULL CHECK(length(trim(project)) > 0),
    customer_code TEXT NOT NULL DEFAULT '',
    sku TEXT NOT NULL CHECK(length(trim(sku)) > 0),
    product_name TEXT NOT NULL CHECK(length(trim(product_name)) > 0),
    site TEXT NOT NULL DEFAULT '',
    component_sku TEXT NOT NULL DEFAULT '',
    component_name TEXT NOT NULL DEFAULT '',
    spec TEXT NOT NULL DEFAULT '',
    material_attr TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '',
    numerator REAL NOT NULL DEFAULT 0 CHECK(numerator >= 0),
    denominator REAL NOT NULL DEFAULT 1 CHECK(denominator > 0),
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by TEXT NOT NULL DEFAULT '',
    CHECK(
      (length(trim(component_sku)) = 0 AND numerator = 0)
      OR (length(trim(component_sku)) > 0 AND numerator > 0)
    )
  )`);
  const seeded = sql
    .exec("SELECT COUNT(*) AS n FROM demo_product_bom")
    .one().n;
  if (!seeded) {
    for (const r of sampleProductBom()) {
      sql.exec(
        `INSERT INTO demo_product_bom
         (seq, project, customer_code, sku, product_name, site, component_sku,
          component_name, spec, material_attr, unit, numerator, denominator,
          note, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        r.seq,
        r.project,
        r.customer_code,
        r.sku,
        r.product_name,
        r.site,
        r.component_sku,
        r.component_name,
        r.spec,
        r.material_attr,
        r.unit,
        r.numerator,
        r.denominator,
        r.note,
        r.updated_at,
        r.updated_by,
      );
    }
  }
}

export function handleDemoProductBomSql(sql, op, payload, user) {
  ensureDemoProductBomTable(sql);
  const readAll = () =>
    sql
      .exec(
        `SELECT ${SELECT_COLS} FROM demo_product_bom
         ORDER BY project, sku, customer_code, seq, id`,
      )
      .toArray()
      .map(normalizeProductBomDbRow);

  if (op === "list") {
    let rows = readAll();
    const proj = String(payload?.project || "").trim();
    const q = String(payload?.q || "").trim().toLowerCase();
    if (proj) rows = rows.filter((r) => r.project === proj);
    if (q) {
      rows = rows.filter((r) =>
        [
          r.project,
          r.customer_code,
          r.sku,
          r.product_name,
          r.site,
          r.component_sku,
          r.component_name,
          r.spec,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q),
      );
    }
    return { rows, summary: summarize(rows) };
  }
  const updatedBy = String(user?.name || "").slice(0, 128);
  if (op === "create") {
    const row = normalizeProductBomRow(payload);
    try {
      const inserted = sql
        .exec(
          `INSERT INTO demo_product_bom
           (seq, project, customer_code, sku, product_name, site, component_sku,
            component_name, spec, material_attr, unit, numerator, denominator,
            note, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
           RETURNING ${SELECT_COLS}`,
          row.seq,
          row.project,
          row.customer_code,
          row.sku,
          row.product_name,
          row.site,
          row.component_sku,
          row.component_name,
          row.spec,
          row.material_attr,
          row.unit,
          row.numerator,
          row.denominator,
          row.note,
          updatedBy,
        )
        .one();
      return { row: normalizeProductBomDbRow(inserted) };
    } catch (err) {
      throw mapDbError(err);
    }
  }
  if (op === "update") {
    const id = parseId(payload?.id);
    const row = normalizeProductBomRow(payload);
    try {
      const rows = sql
        .exec(
          `UPDATE demo_product_bom SET
            seq = ?, project = ?, customer_code = ?, sku = ?, product_name = ?,
            site = ?, component_sku = ?, component_name = ?, spec = ?,
            material_attr = ?, unit = ?, numerator = ?, denominator = ?,
            note = ?, updated_at = datetime('now'), updated_by = ?
           WHERE id = ?
           RETURNING ${SELECT_COLS}`,
          row.seq,
          row.project,
          row.customer_code,
          row.sku,
          row.product_name,
          row.site,
          row.component_sku,
          row.component_name,
          row.spec,
          row.material_attr,
          row.unit,
          row.numerator,
          row.denominator,
          row.note,
          updatedBy,
          id,
        )
        .toArray();
      if (!rows.length) throw httpError("BOM 记录不存在或已被删除", 404);
      return { row: normalizeProductBomDbRow(rows[0]) };
    } catch (err) {
      throw mapDbError(err);
    }
  }
  if (op === "delete") {
    const id = parseId(payload?.id);
    const deleted = sql
      .exec("DELETE FROM demo_product_bom WHERE id = ? RETURNING id", id)
      .toArray();
    if (!deleted.length) throw httpError("BOM 记录不存在或已被删除", 404);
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
          `DELETE FROM demo_product_bom WHERE id IN (${placeholders}) RETURNING id`,
          ...slice,
        )
        .toArray().length;
    }
    return { ok: true, deleted };
  }
  throw httpError("未知操作", 400);
}
