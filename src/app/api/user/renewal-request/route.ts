import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getUserSession } from "@/lib/user-auth";
import { findGrantById, findGrantByToken } from "@/lib/grants";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { sendBarkNotification } from "@/lib/observability/bark";
import { renderSystemTemplate } from "@/lib/email-templates";
import { getSetting } from "@/lib/settings";

const checkRate = createGuardedLimiter({
  perIpMax: 5,
  windowMs: 15 * 60 * 1000,
  globalMax: 100,
});

/** 前台提交「下载凭证续期 / 重置次数」申请 */
export async function POST(req: NextRequest) {
  const rl = checkRate(getClientIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: `提交过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { grantId?: number; token?: string; reason?: string; contact?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const user = await getUserSession();
  const grant = body.token
    ? findGrantByToken(String(body.token).trim())
    : body.grantId
      ? findGrantById(Number(body.grantId))
      : undefined;

  if (!grant) {
    return NextResponse.json({ error: "未找到对应的下载凭证" }, { status: 404 });
  }
  // 按 ID 申请时必须校验归属权；凭随机不可猜 token 申请时允许未登录访客提交
  if (!body.token && (!user || grant.user_id !== user.id)) {
    return NextResponse.json({ error: "无权操作该凭证" }, { status: 403 });
  }
  if (grant.revoked) {
    return NextResponse.json(
      { error: "该凭证已被管理员撤销，请联系客服人工处理" },
      { status: 403 }
    );
  }

  const reason = String(body.reason ?? "").trim().slice(0, 300);
  if (!reason) {
    return NextResponse.json({ error: "请简要说明续期/重置原因" }, { status: 400 });
  }
  const contact =
    String(body.contact ?? "").trim().slice(0, 100) || user?.email || grant.email || null;

  const db = getDb();
  const existingPending = db
    .prepare(
      "SELECT id FROM grant_renewal_requests WHERE grant_id = ? AND status = 'pending' LIMIT 1"
    )
    .get(grant.id) as { id: number } | undefined;
  if (existingPending) {
    return NextResponse.json({
      ok: true,
      alreadyPending: true,
      message: "你的续期申请已在处理队列中，请耐心等待管理员审批。",
    });
  }

  const proj = db
    .prepare("SELECT title FROM projects WHERE id = ?")
    .get(grant.project_id) as { title: string } | undefined;

  db.prepare(
    `INSERT INTO grant_renewal_requests (grant_id, project_id, user_id, contact, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`
  ).run(grant.id, grant.project_id, user?.id ?? grant.user_id ?? null, contact, reason);

  // 异步推送 Bark 通知给站长（不阻塞响应）
  const tpl = renderSystemTemplate("push_new_renewal", {
    siteName: getSetting("site_name") || "源仓",
    projectTitle: proj?.title ?? grant.project_id,
    reason,
    email: contact || "访客",
  });
  void sendBarkNotification({
    eventKind: "firing",
    title: tpl.subject,
    body: tpl.body,
    group: "codenice-renewals",
  }).catch(() => {});

  return NextResponse.json({
    ok: true,
    message: "续期申请已提交，管理员审批通过后凭证将自动恢复并延期。",
  });
}
