-- Unify packaging_bom and product_bom into a single BOM table driven by numerator/denominator usage.
-- For box-based / packaging materials (denominator > 1): denominator = qty per full box, numerator = usage per box.
-- For per-piece materials (denominator = 1): usage = qty * numerator / denominator.
DROP TABLE IF EXISTS packaging_bom;
DROP TABLE IF EXISTS product_bom;

CREATE TABLE product_bom (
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
);

CREATE INDEX idx_product_bom_project_product
  ON product_bom(project, customer_code, sku);

CREATE INDEX idx_product_bom_component
  ON product_bom(upper(component_sku));
