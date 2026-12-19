import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { resetGrantDownloadCount } from "@/lib/grants";
import { sendMail } from "@/lib/mailer";
import { renderSystemTemplate } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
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
    .prepare(
      `SELECT r.*, p.title AS project_title,
              COALESCE(u.email, g.email) AS notify_email
         FROM grant_renewal_requests r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN access_grants g ON g.id = r.grant_id
         LEFT JOIN users u ON u.id = g.user_id
        WHERE r.id = ?`
    )
    .get(reqId) as
    | {
        id: number;
        grant_id: number;
        project_id: string;
        status: string;
        project_title: string | null;
        notify_email: string | null;
      }
    | undefined;
  if (!row) {
    return NextResponse.json({ error: "申请不存在" }, { status: 404 });
  }
  if (row.status !== "pending") {
    return NextResponse.json(
      { error: "该续期申请已处理，无法重复审批" },
      { status: 409 }
    );
  }

  const adminNote = String(body.adminNote ?? "").trim().slice(0, 200) || null;
  const settings = getSettings();
  const base = getSiteUrl(req.nextUrl.origin);
  const projectLabel = row.project_title || row.project_id;

  if (decision === "approve") {
    const rawDays = Number(body.days ?? 30);
    const days = Number.isFinite(rawDays) && rawDays > 0
      ? Math.max(1, Math.min(Math.floor(rawDays), 3650))
      : 30;
    const changed = db.transaction(() => {
      const upd = db
        .prepare(
          `UPDATE grant_renewal_requests
              SET status = 'approved',
                  admin_note = ?,
                  handled_by = ?,
                  handled_at = datetime('now','localtime')
            WHERE id = ? AND status = 'pending'`
        )
        .run(adminNote ?? `延期 ${days} 天并重置次数`, session.username, reqId);
      if (upd.changes === 0) return false;

      db.prepare(
        `UPDATE access_grants
            SET expires_at = CASE
                  WHEN expires_at IS NOT NULL AND expires_at > datetime('now','localtime')
                    THEN datetime(expires_at, ?)
                  ELSE datetime('now','localtime', ?)
                END,
                revoked = 0
          WHERE id = ?`
      ).run(`+${days} days`, `+${days} days`, row.grant_id);
      resetGrantDownloadCount(row.grant_id);
      return true;
    })();

    if (!changed) {
      return NextResponse.json({ error: "该续期申请已处理" }, { status: 409 });
    }

    if (row.notify_email) {
      const tpl = renderSystemTemplate("sys_renewal_approved", {
        siteName: settings.site_name || "源仓",
        projectTitle: projectLabel,
        detail: `已延期 ${days} 天并重置下载次数`,
        adminNote: adminNote ? `- 管理员备注：${adminNote}` : "",
        redeemUrl: `${base}/account`,
      });
      await sendMail({
        to: row.notify_email,
        subject: tpl.subject,
        text: tpl.body,
        theme: tpl.theme,
        kind: "system",
      }).catch(() => {});
    }

    logAdmin(
      session,
      "grant.renewal_approve",
      String(row.grant_id),
      `审批通过续期申请 #${reqId}（+${days} 天并重置次数）`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, status: "approved" });
  }

  const upd = db
    .prepare(
      `UPDATE grant_renewal_requests
          SET status = 'rejected',
              admin_note = ?,
              handled_by = ?,
              handled_at = datetime('now','localtime')
        WHERE id = ? AND status = 'pending'`
    )
    .run(adminNote ?? "管理员已拒绝", session.username, reqId);
  if (upd.changes === 0) {
    return NextResponse.json({ error: "该续期申请已处理" }, { status: 409 });
  }

  if (row.notify_email) {
    const tpl = renderSystemTemplate("sys_renewal_rejected", {
      siteName: settings.site_name || "源仓",
      projectTitle: projectLabel,
      adminNote: adminNote ?? "管理员已拒绝",
      redeemUrl: `${base}/account`,
    });
    await sendMail({
      to: row.notify_email,
      subject: tpl.subject,
      text: tpl.body,
      theme: tpl.theme,
      kind: "system",
    }).catch(() => {});
  }

  logAdmin(
    session,
    "grant.renewal_reject",
    String(row.grant_id),
    `拒绝续期申请 #${reqId}${adminNote ? `：${adminNote}` : ""}`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, status: "rejected" });
}
