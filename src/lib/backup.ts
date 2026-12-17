import fs from "node:fs";
import path from "node:path";
import { getDb, getDbPaths } from "./db";
import { getSetting } from "./settings";

export function backupsDir(): string {
  return path.join(getDbPaths().dataDir, "backups");
}

function formatStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  );
}

/** 按 BACKUP_KEEP（默认 30）裁剪最旧的数据库备份文件 */
export function pruneOldBackups(keep?: number): number {
  const limit = Math.max(
    1,
    Math.min(keep ?? (Number(process.env.BACKUP_KEEP) || 30), 365)
  );
  const dir = backupsDir();
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return 0;

  const files = fs
    .readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((name) => name.endsWith(".db") && /^[\w.-]+$/.test(name))
    .map((name) => {
      const full = path.join(dir, name);
      const stat = fs.statSync(/*turbopackIgnore: true*/ full);
      return { name, full, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  let removed = 0;
  for (const old of files.slice(limit)) {
    try {
      fs.unlinkSync(/*turbopackIgnore: true*/ old.full);
      removed += 1;
    } catch {
      // ignore
    }
  }
  return removed;
}

/** 执行一次 WAL 安全的 SQLite 在线备份并自动轮转清理旧备份 */
export async function createDbBackup(prefix = "app"): Promise<{
  name: string;
  sizeBytes: number;
  createdAt: string;
  pruned: number;
}> {
  const dir = backupsDir();
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });

  const stamp = formatStamp(new Date());
  let name = `${prefix}-${stamp}.db`;
  let dest = path.join(dir, name);
  if (fs.existsSync(/*turbopackIgnore: true*/ dest)) {
    const suffix = Math.random().toString(36).slice(2, 6);
    name = `${prefix}-${stamp}-${suffix}.db`;
    dest = path.join(dir, name);
  }
  const partial = `${dest}.partial`;
  try {
    await getDb().backup(partial);
    fs.renameSync(/*turbopackIgnore: true*/ partial, dest);
  } catch (err) {
    try {
      fs.unlinkSync(/*turbopackIgnore: true*/ partial);
    } catch {
      /* ignore cleanup error */
    }
    throw err;
  }
  const stat = fs.statSync(/*turbopackIgnore: true*/ dest);
  const pruned = pruneOldBackups();

  return {
    name,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
    pruned,
  };
}

/** 每日自动在线备份（由后台调度器周期性检查，每天最多执行一次） */
export async function runDailyAutoBackupIfDue(): Promise<string> {
  if (getSetting("auto_backup_enabled") === "false") {
    return "自动备份已关闭，跳过";
  }
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const last = (
    db
      .prepare("SELECT value FROM site_settings WHERE key = 'auto_backup_last_date'")
      .get() as { value: string } | undefined
  )?.value;
  if (last === today) {
    return `今日（${today}）已完成自动备份，跳过`;
  }

  const info = await createDbBackup("auto");
  db.prepare(
    `INSERT INTO site_settings (key, value) VALUES ('auto_backup_last_date', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(today);

  return `自动备份成功：${info.name}（${info.sizeBytes} bytes，裁剪旧备份 ${info.pruned} 份）`;
}
