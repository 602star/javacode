import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import {
  buildUnsubscribeUrl,
  isMailConfigured,
  renderEmailHtml,
  resendFailedOutboxEmails,
} from "@/lib/mailer";
import { normalizeEmailTheme } from "@/lib/email-templates";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { appendDateRange } from "@/lib/date-filter";
import { safeCsvCell } from "@/lib/observability/redact";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const sp = req.nextUrl.searchParams;
  const db = getDb();

  // 单封邮件 HTML 预览（按需拉取，避免列表批量暴露明文交付链接）
  const previewId = Number(sp.get("previewId") ?? 0);
  if (Number.isInteger(previewId) && previewId > 0) {
    const row = db
      .prepare(
        "SELECT id, recipient, subject, body, include_unsubscribe, theme FROM email_outbox WHERE id = ?"
      )
      .get(previewId) as
      | {
          id: number;
          recipient: string;
          subject: string;
          body: string;
          include_unsubscribe: number;
          theme?: string;
        }
      | undefined;
    if (!row) {
      return NextResponse.json({ error: "邮件记录不存在" }, { status: 404 });
    }
    const unsubUrl = row.include_unsubscribe ? buildUnsubscribeUrl(row.recipient) : undefined;
    return NextResponse.json({
      id: row.id,
      subject: row.subject,
      body: row.body,
      theme: normalizeEmailTheme(row.theme, "brand"),
      html: renderEmailHtml(row.subject, row.body, {
        unsubscribeUrl: unsubUrl,
        theme: normalizeEmailTheme(row.theme, "brand"),
      }),
    });
  }

  const status = sp.get("status") || "";
  const kind = sp.get("kind") || "";
  const campaignId = Number(sp.get("campaignId") ?? 0);
  const q = (sp.get("q") || "").trim();
  const exportFmt = sp.get("export") || "";
  const page = Math.max(Number(sp.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(sp.get("pageSize") ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE, 1),
    MAX_PAGE_SIZE
  );

  let where = "WHERE 1=1";
  const args: Array<string | number> = [];
  if (status) {
    where += " AND status = ?";
    args.push(status);
  }
  if (kind && ["system", "broadcast", "test"].includes(kind)) {
    where += " AND kind = ?";
    args.push(kind);
  }
  if (Number.isInteger(campaignId) && campaignId > 0) {
    where += " AND campaign_id = ?";
    args.push(campaignId);
  }
  if (q) {
    where += " AND (recipient LIKE ? OR subject LIKE ? OR body LIKE ?)";
    const like = `%${q}%`;
    args.push(like, like, like);
  }
  where = appendDateRange(where, args, "created_at", sp);

  if (exportFmt === "csv") {
    const rows = db
      .prepare(
        `SELECT id, recipient, subject, kind, campaign_id, status, error, created_at, sent_at, scheduled_at
           FROM email_outbox ${where} ORDER BY id DESC LIMIT 10000`
      )
      .all(...args) as Array<Record<string, unknown>>;

    const headers = [
      "ID",
      "收件人",
      "主题",
      "类型",
      "群发批次ID",
      "状态",
      "失败原因",
      "创建时间",
      "发送时间",
      "预约时间",
    ];
    const lines = rows.map((r) =>
      [
        r.id,
        r.recipient,
        r.subject,
        r.kind,
        r.campaign_id ?? "",
        r.status,
        r.error ?? "",
        r.created_at,
        r.sent_at ?? "",
        r.scheduled_at ?? "",
      ]
        .map(safeCsvCell)
        .join(",")
    );
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    logAdmin(
      session,
      "email.outbox.export",
      `${rows.length} 封`,
      `导出发件箱 CSV（${rows.length} 条记录）`,
      getClientIp(req)
    );
    return new NextResponse("\uFEFF" + [headers.join(","), ...lines].join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="email-outbox-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM email_outbox ${where}`).get(...args) as {
      c: number;
    }
  ).c;

  const rows = db
    .prepare(
      // 不回传完整 body：其中含明文下载链接与兑换码
      `SELECT id, recipient, subject, status, kind, campaign_id, scheduled_at, error, created_at, sent_at,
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
