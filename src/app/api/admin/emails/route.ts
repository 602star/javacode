import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { isMailConfigured, resendFailedOutboxEmails } from "@/lib/mailer";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { appendDateRange } from "@/lib/date-filter";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const status = req.nextUrl.searchParams.get("status") || "";
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(
      Number(req.nextUrl.searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) ||
        DEFAULT_PAGE_SIZE,
      1
    ),
    MAX_PAGE_SIZE
  );

  const db = getDb();

  let where = "WHERE 1=1";
  const args: Array<string | number> = [];
  if (status) {
    where += " AND status = ?";
    args.push(status);
  }
  if (q) {
    where += " AND (recipient LIKE ? OR subject LIKE ? OR body LIKE ?)";
    const like = `%${q}%`;
    args.push(like, like, like);
  }
  where = appendDateRange(where, args, "created_at", req.nextUrl.searchParams);

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM email_outbox ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const rows = db
    .prepare(
      // 不回传完整 body：其中含明文下载链接与兑换码，
      // 列表页批量返回等于把所有历史交付凭证暴露给任何一个管理员。
      `SELECT id, recipient, subject, status, error, created_at, sent_at,
              substr(body, 1, 200) AS body_preview
         FROM email_outbox ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({
    emails: rows,
    total,
    page,
    pageSize,
    configured: isMailConfigured(),
  });
}

/** 批量重发失败/未发邮件（单次最多 30 封） */
export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  if (!isMailConfigured()) {
    return NextResponse.json(
      { error: "未配置 SMTP，请先在站点设置中配置并保存" },
      { status: 400 }
    );
  }

  const res = await resendFailedOutboxEmails(30);
  logAdmin(
    session,
    "email.bulk_resend",
    `${res.total} 封`,
    `批量重发邮件：成功 ${res.sent} 封，失败 ${res.failed} 封`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, ...res });
}
