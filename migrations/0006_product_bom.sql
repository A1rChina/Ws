CREATE TABLE IF NOT EXISTS product_bom (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project TEXT NOT NULL CHECK(length(trim(project)) > 0),
  customer_code TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL CHECK(length(trim(sku)) > 0),
  product_name TEXT NOT NULL CHECK(length(trim(product_name)) > 0),
  site TEXT NOT NULL DEFAULT '',
  component_sku TEXT NOT NULL DEFAULT '',
  component_name TEXT NOT NULL DEFAULT '',
  qty_per_unit REAL NOT NULL DEFAULT 0 CHECK(qty_per_unit >= 0),
  unit TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT NOT NULL DEFAULT '',
  CHECK(
    (length(trim(component_sku)) = 0 AND qty_per_unit = 0)
    OR (length(trim(component_sku)) > 0 AND qty_per_unit > 0)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_bom_unique
  ON product_bom(project, sku, upper(component_sku));

CREATE INDEX IF NOT EXISTS idx_product_bom_project_product
  ON product_bom(project, sku);

CREATE INDEX IF NOT EXISTS idx_product_bom_component
  ON product_bom(upper(component_sku));
