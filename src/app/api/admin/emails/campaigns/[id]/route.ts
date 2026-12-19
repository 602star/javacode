import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import {
  isMailConfigured,
  kickBroadcastWorker,
  refreshCampaignStats,
} from "@/lib/mailer";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** 对指定群发批次执行操作：cancel（取消剩余待发）或 retry_failed（重发该批次失败项） */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const { id: rawId } = await context.params;
  const campaignId = Number(rawId);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return NextResponse.json({ error: "无效的批次 ID" }, { status: 400 });
  }

  let body: { action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const campaign = db
    .prepare("SELECT id, subject, status FROM email_campaigns WHERE id = ?")
    .get(campaignId) as { id: number; subject: string; status: string } | undefined;
  if (!campaign) {
    return NextResponse.json({ error: "群发批次不存在" }, { status: 404 });
  }

  if (body.action === "cancel") {
    const res = db
      .prepare(
        `UPDATE email_outbox
            SET status = 'cancelled', error = '管理员手动取消群发批次'
          WHERE campaign_id = ? AND status = 'pending'`
      )
      .run(campaignId);
    db.prepare(
      "UPDATE email_campaigns SET status = 'cancelled', completed_at = datetime('now','localtime') WHERE id = ?"
    ).run(campaignId);
    refreshCampaignStats(campaignId);

    logAdmin(
      guard.session,
      "email.campaign.cancel",
      `批次 #${campaignId}`,
      `取消剩余 ${res.changes} 封待发邮件（${campaign.subject}）`,
      getClientIp(req),
      "warn"
    );
    return NextResponse.json({
      ok: true,
      cancelled: res.changes,
      message: `已取消批次 #${campaignId} 中剩余的 ${res.changes} 封待发邮件`,
    });
  }

  if (body.action === "retry_failed") {
    if (!isMailConfigured()) {
      return NextResponse.json(
        { error: "未配置 SMTP，请先前往站点设置配置并保存" },
        { status: 400 }
      );
    }
    const res = db
      .prepare(
        `UPDATE email_outbox
            SET status = 'pending', error = NULL, next_retry_at = NULL, scheduled_at = NULL
          WHERE campaign_id = ? AND status IN ('failed', 'skipped')`
      )
      .run(campaignId);
    if (res.changes === 0) {
      return NextResponse.json({ error: "该批次没有需要重发的失败邮件" }, { status: 400 });
    }
    db.prepare(
      "UPDATE email_campaigns SET status = 'queued', completed_at = NULL WHERE id = ?"
    ).run(campaignId);
    refreshCampaignStats(campaignId);
    kickBroadcastWorker();

    logAdmin(
      guard.session,
      "email.campaign.retry",
      `批次 #${campaignId}`,
      `重新入队 ${res.changes} 封失败邮件（${campaign.subject}）`,
      getClientIp(req)
    );
    return NextResponse.json({
      ok: true,
      requeued: res.changes,
      message: `已将批次 #${campaignId} 的 ${res.changes} 封失败邮件重新加入发送队列`,
    });
  }

  return NextResponse.json({ error: "不支持的操作类型" }, { status: 400 });
}
