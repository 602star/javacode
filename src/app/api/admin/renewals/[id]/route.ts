import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { resetGrantDownloadCount } from "@/lib/grants";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const reqId = Number(id);
  if (!Number.isFinite(reqId)) {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }

  let body: { decision?: string; days?: number; adminNote?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const decision = body.decision === "approve" ? "approve" : body.decision === "reject" ? "reject" : "";
  if (!decision) {
    return NextResponse.json({ error: "无效审批操作" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT * FROM grant_renewal_requests WHERE id = ?")
    .get(reqId) as
    | { id: number; grant_id: number; project_id: string; status: string }
    | undefined;
  if (!row) {
    return NextResponse.json({ error: "申请不存在" }, { status: 404 });
  }

  const adminNote = String(body.adminNote ?? "").trim().slice(0, 200) || null;

  if (decision === "approve") {
    const days = Math.max(1, Math.min(Math.floor(Number(body.days ?? 30) || 30), 3650));
    db.transaction(() => {
      db.prepare(
        `UPDATE access_grants
            SET expires_at = datetime('now','localtime', ?),
                revoked = 0
          WHERE id = ?`
      ).run(`+${days} days`, row.grant_id);
      resetGrantDownloadCount(row.grant_id);
      db.prepare(
        `UPDATE grant_renewal_requests
            SET status = 'approved',
                admin_note = ?,
                handled_by = ?,
                handled_at = datetime('now','localtime')
          WHERE id = ?`
      ).run(adminNote ?? `延期 ${days} 天并重置次数`, session.username, reqId);
    })();
    logAdmin(
      session,
      "grant.renewal_approve",
      String(row.grant_id),
      `审批通过续期申请 #${reqId}（+${days} 天并重置次数）`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, status: "approved" });
  }

  db.prepare(
    `UPDATE grant_renewal_requests
        SET status = 'rejected',
            admin_note = ?,
            handled_by = ?,
            handled_at = datetime('now','localtime')
      WHERE id = ?`
  ).run(adminNote ?? "管理员已拒绝", session.username, reqId);

  logAdmin(
    session,
    "grant.renewal_reject",
    String(row.grant_id),
    `拒绝续期申请 #${reqId}`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, status: "rejected" });
}
