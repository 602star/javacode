import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb, getDbPaths, resetDb } from "@/lib/db";
import { createDbBackup } from "@/lib/backup";
import { invalidateIpBlacklistCache } from "@/lib/ip-block";
import { requireSuper } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

function resolveBackupPath(name: string): string | null {
  if (!/^[\w.-]+\.db$/.test(name) || name.includes("..")) return null;
  const dir = path.join(getDbPaths().dataDir, "backups");
  const abs = path.resolve(dir, name);
  const rel = path.relative(dir, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return abs;
}

/** 下载指定备份文件（仅超管） */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const { name } = await params;
  const abs = resolveBackupPath(name);
  if (!abs || !fs.existsSync(/*turbopackIgnore: true*/ abs)) {
    return NextResponse.json({ error: "备份文件不存在" }, { status: 404 });
  }

  const stat = fs.statSync(/*turbopackIgnore: true*/ abs);
  const stream = Readable.toWeb(
    fs.createReadStream(/*turbopackIgnore: true*/ abs)
  ) as unknown as ReadableStream;

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(name)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/** 删除指定备份文件（仅超管） */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const { name } = await params;
  const abs = resolveBackupPath(name);
  if (!abs || !fs.existsSync(/*turbopackIgnore: true*/ abs)) {
    return NextResponse.json({ error: "备份文件不存在" }, { status: 404 });
  }

  fs.unlinkSync(/*turbopackIgnore: true*/ abs);
  logAdmin(
    auth.session,
    "system.backup_delete",
    name,
    `删除历史备份 ${name}`,
    getClientIp(req),
    "warn"
  );
  return NextResponse.json({ ok: true });
}

/** 校验并安全恢复指定历史备份（先 PRAGMA integrity_check -> 自动留存恢复前备份 -> SQLite 在线覆写恢复） */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const auth = await requireSuper();
  if ("error" in auth) return auth.error;

  const { name } = await params;
  const abs = resolveBackupPath(name);
  if (!abs || !fs.existsSync(/*turbopackIgnore: true*/ abs)) {
    return NextResponse.json({ error: "备份文件不存在" }, { status: 404 });
  }

  let backupDb: Database.Database | null = null;
  try {
    backupDb = new Database(abs, { readonly: true });
    const check = backupDb.pragma("integrity_check") as Array<{
      integrity_check: string;
    }>;
    if (!check.length || check[0].integrity_check !== "ok") {
      return NextResponse.json(
        { error: "备份文件完整性校验未通过，已拒绝恢复" },
        { status: 400 }
      );
    }

    // 恢复前自动生成一份当前库回滚点
    const pre = await createDbBackup("pre-restore");
    // 使用 SQLite 在线 backup API 从历史备份覆写到当前主库
    await backupDb.backup(getDbPaths().dbPath);
    // 重置单例连接并立即触发 getDb()，确保较早版本的备份自动补跑最新增量迁移
    resetDb();
    getDb();
    invalidateIpBlacklistCache();
    revalidatePath("/", "layout");

    logAdmin(
      auth.session,
      "system.backup_restore",
      name,
      `从备份 ${name} 恢复数据库（已自动留存恢复前快照 ${pre.name}）`,
      getClientIp(req),
      "danger"
    );

    return NextResponse.json({
      ok: true,
      restoredFrom: name,
      preRestoreBackup: pre.name,
      message: `已成功恢复至 ${name}（已自动备份当前状态为 ${pre.name}）`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `恢复失败：${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    );
  } finally {
    try {
      backupDb?.close();
    } catch {
      // ignore
    }
  }
}
