ALTER TABLE users ADD COLUMN activation_required INTEGER NOT NULL DEFAULT 0
  CHECK (activation_required IN (0,1));

INSERT INTO users(name, role, salt, password_hash, activation_required)
SELECT 'mar', '管理员', 'fa181675743300a3c438c0550c394dfd', 'd5cf800cdaa6d586915591648a2dd7ac8f77dee13dcc94539def3fe218e4777d', 1
WHERE NOT EXISTS (SELECT 1 FROM migrated_accounts WHERE name='mar')
ON CONFLICT(name) DO NOTHING;
