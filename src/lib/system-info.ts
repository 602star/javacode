import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { getDb, getDbPaths } from "./db";

/**
 * 系统运行状态采集。
 *
 * 供后台「系统状态」页展示：进程内存、宿主内存、CPU、数据库体积与构成、
 * 交付文件占用。全部为只读探测，任何一项失败都不应让整页崩掉。
 */

export type SystemInfo = {
  runtime: {
    nodeVersion: string;
    platform: string;
    arch: string;
    pid: number;
    env: string;
    hostname: string;
    uptimeSec: number;
    startedAt: string;
  };
  memory: {
    /** 进程占用（RSS 才是真实占用的物理内存） */
    process: {
      rss: number;
      heapTotal: number;
      heapUsed: number;
      external: number;
      arrayBuffers: number;
    };
    /** 宿主机内存 */
    system: {
      total: number;
      free: number;
      used: number;
      usedPct: number;
    };
  };
  cpu: {
    count: number;
    model: string;
    /** Windows 上 loadavg 恒为 0，前端需说明 */
    loadAvg: number[];
    loadAvgSupported: boolean;
  };
  database: {
    path: string;
    sizeBytes: number;
    walBytes: number;
    shmBytes: number;
    totalBytes: number;
    pageCount: number;
    pageSize: number;
    /** 已用页 = 总页 - 空闲页 */
    usedPages: number;
    freelistCount: number;
    freelistBytes: number;
    journalMode: string;
    tableCount: number;
    indexCount: number;
    tables: Array<{ name: string; rows: number }>;
  };
  storage: {
    dir: string;
    exists: boolean;
    sizeBytes: number;
    fileCount: number;
  };
};

/** 只读探测：取文件体积，不存在则返回 0 */
function fileSize(p: string): number {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

/** 递归统计目录体积与文件数 */
function dirStats(dir: string): { sizeBytes: number; fileCount: number } {
  let sizeBytes = 0;
  let fileCount = 0;

  const walk = (d: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return; // 目录不存在 / 无权限：忽略
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        walk(full);
      } else if (e.isFile()) {
        sizeBytes += fileSize(full);
        fileCount += 1;
      }
    }
  };

  walk(dir);
  return { sizeBytes, fileCount };
}

/** 取 PRAGMA 的单个标量值 */
function pragmaNum(db: ReturnType<typeof getDb>, name: string): number {
  try {
    const row = db.prepare(`PRAGMA ${name}`).get() as
      | Record<string, number>
      | undefined;
    if (!row) return 0;
    const v = Object.values(row)[0];
    return typeof v === "number" ? v : 0;
  } catch {
    return 0;
  }
}

export function getSystemInfo(): SystemInfo {
  const db = getDb();
  const { dbPath } = getDbPaths();

  // —— 数据库文件体积 ——
  // WAL 模式下未 checkpoint 的事务在 -wal 文件里，只报 .db 会严重低估
  const sizeBytes = fileSize(dbPath);
  const walBytes = fileSize(`${dbPath}-wal`);
  const shmBytes = fileSize(`${dbPath}-shm`);

  // —— 页级构成 ——
  const pageCount = pragmaNum(db, "page_count");
  const pageSize = pragmaNum(db, "page_size");
  const freelistCount = pragmaNum(db, "freelist_count");

  let journalMode = "unknown";
  try {
    const row = db.prepare("PRAGMA journal_mode").get() as
      | { journal_mode: string }
      | undefined;
    journalMode = row?.journal_mode ?? "unknown";
  } catch {
    /* 忽略 */
  }

  // —— 表清单与行数 ——
  let tables: Array<{ name: string; rows: number }> = [];
  let indexCount = 0;
  try {
    const names = db
      .prepare(
        `SELECT name FROM sqlite_master
          WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
          ORDER BY name`
      )
      .all() as Array<{ name: string }>;

    tables = names.map(({ name }) => {
      let rows = 0;
      try {
        // name 来自 sqlite_master，非用户输入；仍加引号防意外字符
        rows = (
          db.prepare(`SELECT COUNT(*) AS c FROM "${name}"`).get() as {
            c: number;
          }
        ).c;
      } catch {
        rows = -1; // 读取失败时用 -1 表示未知，前端显示 "—"
      }
      return { name, rows };
    });

    indexCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM sqlite_master
            WHERE type = 'index' AND name NOT LIKE 'sqlite_%'`
        )
        .get() as { c: number }
    ).c;
  } catch {
    /* 忽略 */
  }

  // —— 内存 ——
  const m = process.memoryUsage();
  const total = os.totalmem();
  const free = os.freemem();
  const cpus = os.cpus();
  const loadAvg = os.loadavg();

  const storageDir = process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  const storageExists = fs.existsSync(storageDir);
  const storage = storageExists
    ? dirStats(storageDir)
    : { sizeBytes: 0, fileCount: 0 };

  return {
    runtime: {
      nodeVersion: process.version,
      platform: os.platform(),
      arch: os.arch(),
      pid: process.pid,
      env: process.env.NODE_ENV ?? "development",
      hostname: os.hostname(),
      uptimeSec: Math.round(process.uptime()),
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    },
    memory: {
      process: {
        rss: m.rss,
        heapTotal: m.heapTotal,
        heapUsed: m.heapUsed,
        external: m.external,
        arrayBuffers: m.arrayBuffers,
      },
      system: {
        total,
        free,
        used: total - free,
        usedPct: total > 0 ? ((total - free) / total) * 100 : 0,
      },
    },
    cpu: {
      count: cpus.length,
      model: cpus[0]?.model?.trim() ?? "unknown",
      loadAvg,
      // Windows 不实现 loadavg，恒返回 [0,0,0]
      loadAvgSupported: os.platform() !== "win32",
    },
    database: {
      path: dbPath,
      sizeBytes,
      walBytes,
      shmBytes,
      totalBytes: sizeBytes + walBytes + shmBytes,
      pageCount,
      pageSize,
      usedPages: Math.max(pageCount - freelistCount, 0),
      freelistCount,
      freelistBytes: freelistCount * pageSize,
      journalMode,
      tableCount: tables.length,
      indexCount,
      tables,
    },
    storage: {
      dir: storageDir,
      exists: storageExists,
      ...storage,
    },
  };
}

/**
 * 数据库完整性检查。
 *
 * quick_check 比 integrity_check 快得多，且能覆盖绝大多数损坏情形。
 * 单独拆出来是因为它可能扫描整库，不宜每次进页面都跑。
 */
export function checkIntegrity(): { ok: boolean; detail: string } {
  try {
    const db = getDb();
    const row = db.prepare("PRAGMA quick_check").get() as
      | Record<string, string>
      | undefined;
    const detail = row ? Object.values(row)[0] : "unknown";
    return { ok: detail === "ok", detail: detail ?? "unknown" };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 字节格式化 / 时长格式化等纯展示工具统一维护在 lib/format.ts，
 *  这里仅重新导出，保持服务端调用方无需改 import 路径。 */
export { formatBytes, formatDuration } from "./format";
