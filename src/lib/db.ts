import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./storage-paths";
import { migrate } from "./db-migrations";
import { seed } from "./db-seed";

const DB_PATH = path.join(DATA_DIR, "app.db");

/** 数据库文件与数据目录路径（供系统状态页统计文件体积） */
export function getDbPaths() {
  return { dataDir: DATA_DIR, dbPath: DB_PATH };
}

let _db: Database.Database | null = null;

/**
 * 关闭并重置单例数据库连接（用于在线恢复旧版备份后强制重新打开并补跑增量迁移）。
 */
export function resetDb(): void {
  if (_db) {
    try {
      _db.close();
    } catch {
      // ignore close errors
    }
    _db = null;
  }
}

export function getDb(): Database.Database {
  if (_db) return _db;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // 写锁冲突时等待而非立即报错。
  // 默认 0 会让并发写直接抛 SQLITE_BUSY，而调用方多处 catch{} 会把它
  // 静默吞掉，表现为日志莫名丢失。5s 足够覆盖 checkpoint 等短暂争用。
  db.pragma("busy_timeout = 5000");

  // 迁移 + 种子放进同一个事务，并且**成功后才发布连接**：
  // 若中途失败（例如并发初始化撞上 ALTER TABLE），回滚并关闭连接，
  // 避免把「半迁移的数据库」缓存进 _db 导致后续请求持续出错。
  try {
    const init = db.transaction(() => {
      migrate(db);
      seed(db);
    });
    init();
  } catch (e) {
    try {
      db.close();
    } catch {
      // 关闭失败不应掩盖原始错误
    }
    throw e;
  }

  _db = db;
  return _db;
}
