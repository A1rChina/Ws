import { readUsers } from "./legacy.mjs";
import { rights } from "./domain.mjs";

const encoder = new TextEncoder();
const bytes = (text) => encoder.encode(text);
const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const random = (length) => hex(crypto.getRandomValues(new Uint8Array(length)));
const digest = async (token) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(token)));

export function validRole(role) {
  return role === "管理员" || Object.hasOwn(rights, role);
}
export function validCredentials(name, password) {
  return (
    typeof name === "string" &&
    name.trim() === name &&
    name.length > 0 &&
    name.length <= 128 &&
    !name.includes("\0") &&
    typeof password === "string" &&
    password.length >= 9 &&
    password.length <= 1024
  );
}

// Workers Web Crypto limits PBKDF2 to 100,000 iterations.
export async function passwordHash(password, salt = random(16)) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: bytes(salt), iterations: 100000 },
    key,
    256,
  );
  return { salt, hash: hex(hash) };
}

// Import only the matching legacy account. Existing and disabled users always use D1.
async function migrateAccount(db, raw, name, password) {
  const entry = readUsers(raw).find((user) => user.name === name);
  if (
    !entry ||
    !crypto.subtle.timingSafeEqual(
      bytes(await digest(password)),
      bytes(await digest(entry.password)),
    )
  )
    return;
  const { salt, hash } = await passwordHash(password);
  await db
    .prepare(
      `INSERT OR IGNORE INTO users(name,role,salt,password_hash)
    SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM migrated_accounts WHERE name=?)`,
    )
    .bind(name, entry.role, salt, hash, name)
    .run();
}

export async function login(db, credentials, legacyUsers) {
  const { name, password, activationCode, newPassword } = credentials ?? {};
  const activating = activationCode !== undefined;
  if (activating) {
    if (
      !validCredentials(name, newPassword) ||
      typeof password !== "string" ||
      password.length !== 6 ||
      typeof activationCode !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        activationCode,
      )
    )
      return null;
  } else if (!validCredentials(name, password)) return null;
  const lookup = db
    .prepare(
      "SELECT salt, password_hash, enabled, activation_required FROM users WHERE name = ?",
    )
    .bind(name);
  let row = await lookup.first();
  if (!row && !activating && legacyUsers) {
    await migrateAccount(db, legacyUsers, name, password);
    row = await lookup.first();
  }
  let { hash } = await passwordHash(
    activating ? activationCode + ":" + password : password,
    row?.salt,
  );
  if (
    !row?.enabled ||
    Boolean(row.activation_required) !== activating ||
    !crypto.subtle.timingSafeEqual(bytes(row.password_hash), bytes(hash))
  )
    return null;

  if (activating) {
    const next = await passwordHash(newPassword);
    const updated = await db
      .prepare(
        `UPDATE users SET salt=?, password_hash=?, activation_required=0
      WHERE name=? AND enabled=1 AND activation_required=1 AND password_hash=? AND salt=?`,
      )
      .bind(next.salt, next.hash, name, hash, row.salt)
      .run();
    if (updated.meta.changes !== 1) return null;
    row.salt = next.salt;
    hash = next.hash;
  }
  const token = random(32);
  const [, inserted] = await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= unixepoch()"),
    db
      .prepare(
        `INSERT INTO sessions(token_hash, name, expires_at)
      SELECT ?, name, unixepoch() + 28800 FROM users
      WHERE name = ? AND enabled = 1 AND activation_required = 0 AND password_hash = ? AND salt = ?`,
      )
      .bind(await digest(token), name, hash, row.salt),
  ]);
  return inserted.meta.changes === 1 ? token : null;
}

export async function session(db, authorization, logout) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1];
  if (!token) return null;
  const hash = await digest(token);
  if (logout) {
    await db
      .prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(hash)
      .run();
    return null;
  }
  const user = await db
    .prepare(
      `SELECT u.name, u.role FROM sessions s
    JOIN users u ON u.name = s.name
    WHERE s.token_hash = ? AND s.expires_at > unixepoch() AND u.enabled = 1 AND u.activation_required = 0`,
    )
    .bind(hash)
    .first();
  return user && validRole(user.role) ? user : null;
}
