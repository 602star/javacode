import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { sendMail } from "@/lib/mailer";
import { renderSystemTemplate } from "@/lib/email-templates";
import { getSiteUrl } from "@/lib/site-url";
import { getSettings } from "@/lib/settings";

const ISSUE_TYPE_LABEL: Record<string, string> = {
  broken_link: "下载/网盘链接失效",
  extract_code: "提取码错误或文件缺失",
  run_error: "源码运行或环境配置报错",
  other: "其他售后问题",
};

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const issueId = Number(id);
  if (!Number.isFinite(issueId) || issueId <= 0) {
    return NextResponse.json({ error: "无效的工单 ID" }, { status: 400 });
  }

  let body: {
    status?: string;
    adminNote?: string;
    notifyUser?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT r.*, p.title AS project_title
         FROM delivery_issue_reports r
         LEFT JOIN projects p ON p.id = r.project_id
        WHERE r.id = ?`
    )
    .get(issueId) as
    | {
        id: number;
        grant_id: number;
        project_id: string;
        user_id: number | null;
        email: string | null;
        issue_type: string;
        description: string;
        status: string;
        admin_note: string | null;
        project_title: string | null;
      }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "工单不存在" }, { status: 404 });
  }

  const nextStatus =
    body.status === "open" ||
    body.status === "resolved" ||
    body.status === "closed"
      ? body.status
      : row.status;
  const adminNote =
    body.adminNote !== undefined
      ? String(body.adminNote).trim().slice(0, 1000) || null
      : row.admin_note;

  const isHandled = nextStatus !== "open";
  db.prepare(
    `UPDATE delivery_issue_reports
        SET status = ?,
            admin_note = ?,
            handled_by = ?,
            handled_at = CASE WHEN ? = 1 THEN datetime('now','localtime') ELSE NULL END
      WHERE id = ?`
  ).run(nextStatus, adminNote, isHandled ? session.username : null, isHandled ? 1 : 0, issueId);

  let mailSent = false;
  let mailStatus: "sent" | "failed" | "skipped" | undefined;
  if (body.notifyUser && row.email) {
    const settings = getSettings();
    const projectLabel = row.project_title || row.project_id;
    const typeLabel = ISSUE_TYPE_LABEL[row.issue_type] || "售后问题";
    const statusLabel =
      nextStatus === "resolved"
        ? "已解决"
        : nextStatus === "closed"
          ? "已关闭"
          : "处理中";
    const base = getSiteUrl(req.nextUrl.origin);
    const tpl = renderSystemTemplate("sys_issue_reply", {
      siteName: settings.site_name || "源仓",
      projectTitle: projectLabel,
      statusLabel: `${statusLabel}（${typeLabel}）`,
      adminNote: adminNote || "管理员已处理完成",
      redeemUrl: `${base}/account`,
    });
    mailStatus = await sendMail({
      to: row.email,
      subject: tpl.subject,
      text: tpl.body,
      theme: tpl.theme,
      kind: "system",
    }).catch(() => "failed" as const);
    mailSent = mailStatus === "sent";
  }

  logAdmin(
    session,
    "issue.update",
    `#${issueId}`,
    `更新售后工单 #${issueId}（${row.project_title || row.project_id}）状态为 ${nextStatus}${mailSent ? "并邮件通知买家" : ""}`,
    getClientIp(req)
  );

  return NextResponse.json({ ok: true, mailSent, ...(mailStatus ? { mailStatus } : {}) });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const issueId = Number(id);
  if (!Number.isFinite(issueId) || issueId <= 0) {
    return NextResponse.json({ error: "无效的工单 ID" }, { status: 400 });
  }

  const db = getDb();
  const info = db
    .prepare("DELETE FROM delivery_issue_reports WHERE id = ?")
    .run(issueId);
  if (info.changes === 0) {
    return NextResponse.json({ error: "工单不存在" }, { status: 404 });
  }

  logAdmin(
    session,
    "issue.delete",
    `#${issueId}`,
    `删除售后工单 #${issueId}`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}
