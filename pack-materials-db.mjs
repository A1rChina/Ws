// The catalog is managed in the ledger. Keep company data out of source control.
export function initPackMaterials(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS pack_materials (
    code TEXT PRIMARY KEY COLLATE NOCASE, name TEXT NOT NULL,
    spec TEXT NOT NULL, site TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
  )`);
}

export function readPackMaterials(sql) {
  return sql
    .exec("SELECT * FROM pack_materials ORDER BY code")
    .toArray()
    .map((row) => ({ ...row, active: !!row.active }));
}

export function writePackMaterials(sql, changes) {
  for (const row of changes)
    sql.exec(
      `INSERT INTO pack_materials(code,name,spec,site,active) VALUES(?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET name=excluded.name, spec=excluded.spec,
      site=excluded.site, active=excluded.active`,
      row.code,
      row.name,
      row.spec,
      row.site,
      Number(row.active),
    );
}
