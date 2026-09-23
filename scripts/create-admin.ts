/**
 * 创建后台超管账号（命令行工具）。
 *
 * 用法：
 *   npx tsx scripts/create-admin.ts <用户名> <密码> [--role=super|admin]
 *
 * 为什么需要它：后台「管理员」页面只有已登录的超管才能进，
 * 一旦唯一超管的密码丢失，就再也进不去后台，只能手改数据库。
 * 预留一个备用超管，或用它抢救。
 *
 * 密码只从命令行参数读取，不落盘、不进日志。
 */
import { getDb } from "../src/lib/db";
import { hashPassword } from "../src/lib/crypto";

function usage(): never {
  console.error(
    [
      "用法: npx tsx scripts/create-admin.ts <用户名> <密码> [--role=super|admin]",
      "",
      "示例:",
      "  npx tsx scripts/create-admin.ts backup '强密码123!'",
      "  npx tsx scripts/create-admin.ts ops '强密码123!' --role=admin",
    ].join("\n")
  );
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length < 2) usage();

const username = args[0].trim();
const password = args[1];
const roleArg = args.find((a) => a.startsWith("--role="));
const role = roleArg?.split("=")[1] === "admin" ? "admin" : "super";

if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
  console.error("用户名只能包含字母、数字、下划线、点和短横线，长度 3-32");
  process.exit(1);
}
if (password.length < 8) {
  console.error("密码至少 8 位（后台账号比前台更敏感，此处要求高于接口的 6 位）");
  process.exit(1);
}

// 重置密码并作废旧会话（token_version + 1）
const ADMIN_RESET_SQL =
  "UPDATE admins SET password_hash = ?, role = ?, status = 'active', " +
  "token_version = token_version + 1 WHERE id = ?";

const db = getDb();

const exists = db
  .prepare("SELECT id FROM admins WHERE username = ?")
  .get(username) as { id: number } | undefined;

if (exists) {
  // 已存在则重置密码，便于找回访问。
  // 同时自增 token_version，作废该账号此前签发的所有会话
  // （密码可能是在账号被盗的情况下才重置的）。
  db.prepare(ADMIN_RESET_SQL).run(hashPassword(password), role, exists.id);
  console.log(`已重置密码: ${username}（角色 ${role}，状态 active，旧会话已失效）`);
} else {
  db.prepare(
    "INSERT INTO admins (username, password_hash, role, status) VALUES (?, ?, ?, 'active')"
  ).run(username, hashPassword(password), role);
  console.log(`已创建: ${username}（角色 ${role}）`);
}

const supers = db
  .prepare("SELECT COUNT(*) AS c FROM admins WHERE role='super' AND status='active'")
  .get() as { c: number };
console.log(`当前启用的超管数: ${supers.c}`);
if (supers.c < 2) {
  console.log("提示: 建议保留至少两个超管，避免密码丢失后无法进入后台。");
}

process.exit(0);