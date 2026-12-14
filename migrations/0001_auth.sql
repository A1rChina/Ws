CREATE TABLE users (
  name TEXT PRIMARY KEY NOT NULL CHECK(length(name) BETWEEN 1 AND 128),
  role TEXT NOT NULL CHECK(role IN ('管理员','跟单','计划','仓库','技术','只读')),
  salt TEXT NOT NULL CHECK(length(salt) = 32),
  password_hash TEXT NOT NULL CHECK(length(password_hash) = 64),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL REFERENCES users(name) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_user ON sessions(name);

CREATE TRIGGER revoke_sessions AFTER UPDATE OF password_hash, salt, enabled ON users
BEGIN
  DELETE FROM sessions WHERE name = OLD.name;
END;
