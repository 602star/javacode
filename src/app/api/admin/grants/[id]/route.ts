import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth";
import {
  findGrantById,
  resetGrantDownloadCount,
  restoreGrant,
  revokeGrant,
} from "@/lib/grants";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { getDb } from "@/lib/db";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const grantId = Number(id);
  if (!Number.isFinite(grantId)) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  let body: { action?: string; days?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const grant = findGrantById(grantId);
  if (!grant) {
    return NextResponse.json({ error: "凭证不存在" }, { status: 404 });
  }

  const action = String(body.action ?? "");

  if (action === "revoke") {
    revokeGrant(grantId);
    logAdmin(session, "grant.revoke", String(grantId), grant.project_id, getClientIp(req));
    return NextResponse.json({ ok: true, status: "revoked" });
  }

  if (action === "restore") {
    restoreGrant(grantId);
    logAdmin(session, "grant.restore", String(grantId), grant.project_id, getClientIp(req));
    return NextResponse.json({ ok: true, status: "active" });
  }

  // 仅重置下载计数（保留过期时间，同步清零各文件/渠道独立计次）
  if (action === "reset_count") {
    resetGrantDownloadCount(grantId);
    logAdmin(session, "grant.reset_count", String(grantId), grant.project_id, getClientIp(req));
    return NextResponse.json({ ok: true });
  }

  // 延长有效期（基于 max(当前时间, 原过期时间) 累加，避免缩短剩余有效期，且严格拦截 NaN）
  if (action === "extend") {
    const rawDays = Number(body.days ?? 30);
    if (!Number.isFinite(rawDays) || rawDays <= 0) {
      return NextResponse.json({ error: "延期天数必须为正整数" }, { status: 400 });
    }
    const days = Math.max(1, Math.min(Math.floor(rawDays), 3650));
    getDb()
      .prepare(
        `UPDATE access_grants
            SET expires_at = CASE
                  WHEN expires_at IS NOT NULL AND expires_at > datetime('now','localtime')
                    THEN datetime(expires_at, ?)
                  ELSE datetime('now','localtime', ?)
                END,
                revoked = 0
          WHERE id = ?`
      )
      .run(`+${days} days`, `+${days} days`, grantId);
    logAdmin(
      session,
      "grant.extend",
      String(grantId),
      `+${days} 天`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
}
