import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { backupsDir, createDbBackup } from "@/lib/backup";
import { getDbPaths } from "@/lib/db";
import { COVERS_DIR } from "@/lib/covers";

function dirTotalBytes(dir: string): number {
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return 0;
  let sum = 0;
  for (const entry of fs.readdirSync(/*turbopackIgnore: true*/ dir, {
    withFileTypes: true,
  })) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) sum += dirTotalBytes(full);
      else if (entry.isFile()) sum += fs.statSync(/*turbopackIgnore: true*/ full).size;
    } catch {
      // ignore
    }
  }
  return sum;
}

/** 列出 data/backups 下的全部历史备份（仅超管） */
export async function GET() {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const dir = backupsDir();
  const storageDir = process.env.APP_STORAGE_DIR
    ? path.resolve(process.env.APP_STORAGE_DIR)
    : path.join(process.cwd(), "storage");
  const { dbPath } = getDbPaths();
  let dbBytes = 0;
  try {
    if (fs.existsSync(/*turbopackIgnore: true*/ dbPath)) {
      dbBytes = fs.statSync(/*turbopackIgnore: true*/ dbPath).size;
    }
  } catch {
    // ignore
  }
  const diskUsage = {
    dbBytes,
    backupsBytes: dirTotalBytes(dir),
    deliveryBytes: dirTotalBytes(path.join(storageDir, "delivery")),
    coversBytes: dirTotalBytes(COVERS_DIR),
  };

  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) {
    return NextResponse.json({ backups: [], diskUsage });
  }

  const entries = fs.readdirSync(/*turbopackIgnore: true*/ dir);
  const backups = entries
    .filter((name) => name.endsWith(".db") && /^[\w.-]+$/.test(name))
    .map((name) => {
      try {
        const full = path.join(dir, name);
        const stat = fs.statSync(/*turbopackIgnore: true*/ full);
        return {
          name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        };
      } catch {
        return null;
      }
    })
    .filter((item): item is { name: string; sizeBytes: number; createdAt: string } => item !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return NextResponse.json({ backups, diskUsage });
}

/** 使用 SQLite 在线备份 API 立即生成一份 WAL 安全的数据库备份（仅超管，自动按 BACKUP_KEEP 轮转） */
export async function POST(req: NextRequest) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  try {
    const info = await createDbBackup("app");
    logAdmin(
      auth.session,
      "system.backup",
      info.name,
      `手动创建在线数据库备份（${info.sizeBytes} bytes${info.pruned > 0 ? `，自动裁剪 ${info.pruned} 份旧备份` : ""}）`,
      getClientIp(req)
    );
    return NextResponse.json({
      ok: true,
      backup: {
        name: info.name,
        sizeBytes: info.sizeBytes,
        createdAt: info.createdAt,
      },
      pruned: info.pruned,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `备份失败：${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  }
}
