import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { passwordHash, validCredentials, validRole } from "./auth.mjs";

const target = process.argv[2];
if (!["--local", "--remote"].includes(target) || process.stdin.isTTY)
  throw Error(
    "用法：node import-users.mjs --local 或 --remote，从标准输入读取用户 JSON 数组",
  );
let users;
try {
  users = JSON.parse(await text(process.stdin));
} catch {
  throw Error("用户 JSON 格式错误");
}
if (!Array.isArray(users) || !users.length) throw Error("请提供非空用户数组");
const names = new Set();
const statements = [];
// Hex literals keep arbitrary Unicode names out of SQL syntax.
const literal = (s) => `CAST(X'${Buffer.from(s).toString("hex")}' AS TEXT)`;
for (const entry of users) {
  const { name, password, role } = entry ?? {};
  if (
    !validCredentials(name, password) ||
    typeof role !== "string" ||
    !validRole(role) ||
    names.has(name)
  )
    throw Error(`第 ${statements.length + 1} 项用户名重复或账号信息无效`);
  names.add(name);
  const { salt, hash } = await passwordHash(password);
  statements.push(`INSERT INTO users(name,role,salt,password_hash)
    VALUES(${literal(name)},${literal(role)},'${salt}','${hash}')
    ON CONFLICT(name) DO UPDATE SET role=excluded.role, salt=excluded.salt, password_hash=excluded.password_hash, activation_required=0;`);
}
const dir = mkdtempSync(join(tmpdir(), "ws-users-"));
try {
  const file = join(dir, "users.sql");
  writeFileSync(file, statements.join("\n"), { mode: 0o600 });
  execFileSync(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      target,
      "--file",
      file,
      "--yes",
    ],
    { stdio: "inherit" },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
