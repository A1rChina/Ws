import { rights } from "./domain.mjs";

function configurationError(message) {
  throw new Error("请检查 Cloudflare 生产环境的 USERS 密钥：" + message);
}

export function readUsers(raw) {
  if (!raw) configurationError("尚未设置。");
  let users;
  try {
    users = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    configurationError("JSON 格式无效，请检查双引号和逗号。");
  }
  if (!Array.isArray(users) || !users.length)
    configurationError("需要非空 JSON 数组，最外层使用 [ ]。");

  const valid = [];
  const names = new Set();
  let issue;
  for (const entry of users) {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    const oldRole = typeof entry?.role === "string" ? entry.role.trim() : "";
    const role =
      oldRole === "跟单"
        ? "交付计划"
        : oldRole === "计划"
          ? "生产计划"
          : oldRole;
    const password = entry?.password;
    if (!name) issue = "name 必须是非空用户名。";
    else if (role !== "管理员" && !Object.hasOwn(rights, role))
      issue =
        "role 必须是管理员、物料计划、交付计划、生产计划、仓库、技术或只读。";
    else if (typeof password !== "string")
      issue = "password 必须用英文双引号包裹。";
    else if (password.length < 12 || /[\r\n]/.test(password))
      issue = "password 至少需要 12 位且不能含换行。";
    else {
      if (names.has(name))
        configurationError("存在重复用户名，请为每个账号设置唯一名称。");
      names.add(name);
      valid.push({ name, role, password });
    }
  }
  if (!valid.length) configurationError(issue);
  return valid;
}
