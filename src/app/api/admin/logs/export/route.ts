import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import { buildLogQuery, LOG_COLUMNS } from "../route";
import { getClientIp } from "@/lib/rate-limit";
import { logAdmin } from "@/lib/admin-log";
import { safeCsvCell } from "@/lib/observability/redact";

/** 导出上限，避免一次拉爆内存 */
const MAX_EXPORT = 50000;

/** CSV 单元格转义（含公式注入防护） */
function csvCell(v: unknown): string {
  return safeCsvCell(v);
}

const HEADERS = [
  "时间",
  "级别",
  "操作人",
  "操作",
  "对象",
  "详情",
  "IP",
];

export async function GET(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const db = getDb();
  const { where, args } = buildLogQuery(req.nextUrl.searchParams);

  const rows = db
    .prepare(
      `SELECT ${LOG_COLUMNS} FROM admin_logs ${where} ORDER BY id DESC LIMIT ?`
    )
    .all(...args, MAX_EXPORT) as Array<{
    created_at: string;
    level: string;
    username: string | null;
    action: string;
    target: string | null;
    detail: string | null;
    ip: string | null;
  }>;

  const lines = [HEADERS.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.created_at,
        r.level,
        r.username ?? "",
        r.action,
        r.target ?? "",
        r.detail ?? "",
        r.ip ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }

  // 带 BOM，Excel 打开中文不乱码
  const csv = "\uFEFF" + lines.join("\r\n");
  const stamp = new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T]/g, "-");

  logAdmin(
    session,
    "logs.export",
    null,
    `导出 ${rows.length} 条审计日志`,
    getClientIp(req),
    "warn"
  );

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="admin-logs-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}