import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { getDbPaths } from "@/lib/db";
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
