CREATE TABLE IF NOT EXISTS packaging_bom (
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
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_packaging_bom_unique
  ON packaging_bom(project, customer_code, sku, upper(package_code));

CREATE INDEX IF NOT EXISTS idx_packaging_bom_product
  ON packaging_bom(project, customer_code, sku);

CREATE INDEX IF NOT EXISTS idx_packaging_bom_package_code
  ON packaging_bom(upper(package_code));
