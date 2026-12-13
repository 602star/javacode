import fs from "node:fs";
import path from "node:path";
import { getDb, getDbPaths } from "@/lib/db";

/**
 * SQLite 专项监控指标（设计基线 5.3.1）。
 *
 * - 明确引擎为 SQLite，绝不伪造 PostgreSQL 专属指标（如 pg_stat_activity / poolWaiting）；
 * - 采集主库/WAL/SHM 体积、journal_mode、busy_timeout、foreign_keys、最近备份状态与 SQLITE_BUSY 计数。
 */

export type SqliteHealthSnapshot = {
  engine: "sqlite";
  ok: boolean;
  pingMs: number;
  journalMode: string;
  busyTimeoutMs: number;
  foreignKeys: boolean;
  sizeBytes: number;
  walBytes: number;
  shmBytes: number;
  totalBytes: number;
  busyCountTotal: number;
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  backupCount: number;
  lastError: string | null;
};

const g = globalThis as unknown as {
  __obsSqliteBusyTotal?: number;
  __obsSqliteLastBusyTotal?: number;
};

export function recordSqliteBusy(): void {
  g.__obsSqliteBusyTotal = (g.__obsSqliteBusyTotal ?? 0) + 1;
}

export function getSqliteBusyTotal(): number {
  return g.__obsSqliteBusyTotal ?? 0;
}

export function consumeSqliteBusyDelta(): number {
  const cur = g.__obsSqliteBusyTotal ?? 0;
  const prev = g.__obsSqliteLastBusyTotal ?? 0;
  g.__obsSqliteLastBusyTotal = cur;
  return Math.max(0, cur - prev);
}

function fileSize(p: string): number {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

function inspectBackups(dataDir: string): {
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  backupCount: number;
} {
  const backupDir = path.join(dataDir, "backups");
  try {
    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.endsWith(".db") || f.endsWith(".sqlite"))
      .map((f) => {
        const st = fs.statSync(path.join(backupDir, f));
        return { name: f, mtimeMs: st.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (files.length === 0) {
      return { lastBackupAt: null, lastBackupFile: null, backupCount: 0 };
    }
    return {
      lastBackupAt: new Date(files[0].mtimeMs).toISOString(),
      lastBackupFile: files[0].name,
      backupCount: files.length,
    };
  } catch {
    return { lastBackupAt: null, lastBackupFile: null, backupCount: 0 };
  }
}

export function sampleSqliteHealth(): SqliteHealthSnapshot {
  const { dataDir, dbPath } = getDbPaths();
  const started = Date.now();
  const sizeBytes = fileSize(dbPath);
  const walBytes = fileSize(`${dbPath}-wal`);
  const shmBytes = fileSize(`${dbPath}-shm`);
  const backup = inspectBackups(dataDir);

  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    const pingMs = Date.now() - started;

    const jm = (db.prepare("PRAGMA journal_mode").get() as { journal_mode?: string } | undefined)
      ?.journal_mode;
    const bt = (db.prepare("PRAGMA busy_timeout").get() as { timeout?: number } | undefined)
      ?.timeout;
    const fk = (db.prepare("PRAGMA foreign_keys").get() as { foreign_keys?: number } | undefined)
      ?.foreign_keys;

    return {
      engine: "sqlite",
      ok: true,
      pingMs,
      journalMode: jm ?? "unknown",
      busyTimeoutMs: typeof bt === "number" ? bt : 5000,
      foreignKeys: fk === 1,
      sizeBytes,
      walBytes,
      shmBytes,
      totalBytes: sizeBytes + walBytes + shmBytes,
      busyCountTotal: getSqliteBusyTotal(),
      ...backup,
      lastError: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/SQLITE_BUSY|SQLITE_LOCKED/i.test(msg)) {
      recordSqliteBusy();
    }
    return {
      engine: "sqlite",
      ok: false,
      pingMs: Date.now() - started,
      journalMode: "unknown",
      busyTimeoutMs: 0,
      foreignKeys: false,
      sizeBytes,
      walBytes,
      shmBytes,
      totalBytes: sizeBytes + walBytes + shmBytes,
      busyCountTotal: getSqliteBusyTotal(),
      ...backup,
      lastError: msg,
    };
  }
}
