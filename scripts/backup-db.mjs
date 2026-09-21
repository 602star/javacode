/**
 * SQLite 备份脚本
 *
 * 用法：
 *   node scripts/backup-db.mjs
 *
 * 说明：
 *   使用 better-sqlite3 的在线备份 API，会正确处理 WAL 中未落盘的数据，
 *   比直接复制 app.db 更可靠。备份输出到 data/backups/。
 *   默认保留最近 30 份，超出自动删除最旧的。
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const KEEP = Number(process.env.BACKUP_KEEP ?? 30);

const root = process.cwd();
const dbPath = path.join(root, "data", "app.db");
const backupDir = path.join(root, "data", "backups");

if (!fs.existsSync(dbPath)) {
  console.error(`✗ 找不到数据库文件：${dbPath}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date()
  .toISOString()
  .replace(/[-:]/g, "")
  .replace(/\..+$/, "")
  .replace("T", "-");
const target = path.join(backupDir, `app-${stamp}.db`);

const db = new Database(dbPath, { readonly: true });

try {
  await db.backup(target);
  const size = (fs.statSync(target).size / 1024).toFixed(1);
  console.log(`✓ 备份完成：${target} (${size} KB)`);
} catch (err) {
  console.error("✗ 备份失败：", err);
  db.close();
  process.exit(1);
}

db.close();

// 清理旧备份，只保留最近 KEEP 份
const files = fs
  .readdirSync(backupDir)
  .filter((f) => f.startsWith("app-") && f.endsWith(".db"))
  .sort();

if (files.length > KEEP) {
  const remove = files.slice(0, files.length - KEEP);
  for (const f of remove) {
    fs.unlinkSync(path.join(backupDir, f));
    console.log(`- 已清理旧备份：${f}`);
  }
}

console.log(`✓ 当前备份数量：${Math.min(files.length, KEEP)}`);
