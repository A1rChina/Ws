-- Deleting an imported account must never restore its old password.
CREATE TABLE migrated_accounts (name TEXT PRIMARY KEY NOT NULL);
INSERT INTO migrated_accounts SELECT name FROM users;
CREATE TRIGGER mark_imported AFTER INSERT ON users
BEGIN
  INSERT OR IGNORE INTO migrated_accounts(name) VALUES (NEW.name);
END;
