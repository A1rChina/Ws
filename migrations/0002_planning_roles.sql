ALTER TABLE users RENAME COLUMN role TO old_role;
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT '只读'
  CHECK(role IN ('管理员','物料计划','交付计划','生产计划','仓库','技术','只读'));
UPDATE users SET role = CASE old_role
  WHEN '跟单' THEN '交付计划'
  WHEN '计划' THEN '生产计划'
  ELSE old_role
END;
ALTER TABLE users DROP COLUMN old_role;
