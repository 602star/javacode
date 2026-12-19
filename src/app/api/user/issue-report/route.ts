import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getUserSession, userUnauthorized } from "@/lib/user-auth";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { sendBarkNotification } from "@/lib/observability/bark";
import { renderSystemTemplate } from "@/lib/email-templates";
import { sendMail } from "@/lib/mailer";
import { getSettings } from "@/lib/settings";

const checkRate = createGuardedLimiter({
  perIpMax: 5,
  windowMs: 15 * 60 * 1000,
  globalMax: 100,
});

const ISSUE_TYPES: Record<string, string> = {
  broken_link: "下载/网盘链接失效",
  extract_code: "提取码错误或文件缺失",
  run_error: "源码运行或环境配置报错",
  other: "其他售后问题",
};

/** 已购用户反馈交付问题（直达后台与 Bark 告警） */
export async function POST(req: NextRequest) {
  const user = await getUserSession();
  if (!user) return userUnauthorized();

  const rl = checkRate(getClientIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: `提交过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { grantId?: number; issueType?: string; description?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const grantId = Number(body.grantId ?? 0);
  const issueType = ISSUE_TYPES[String(body.issueType ?? "")]
    ? String(body.issueType)
    : "broken_link";
  const description = String(body.description ?? "").trim().slice(0, 500);
  if (!Number.isFinite(grantId) || grantId <= 0 || description.length < 4) {
    return NextResponse.json(
      { error: "请填写具体的问题描述（至少 4 个字）" },
      { status: 400 }
    );
  }

  const db = getDb();
  const grant = db
    .prepare(
      `SELECT g.id, g.project_id, p.title AS project_title
         FROM access_grants g
         LEFT JOIN projects p ON p.id = g.project_id
        WHERE g.id = ? AND g.user_id = ? AND g.revoked = 0`
    )
    .get(grantId, user.id) as
    | { id: number; project_id: string; project_title: string | null }
    | undefined;

  if (!grant) {
    return NextResponse.json(
      { error: "未找到对应的有效购买凭证" },
      { status: 404 }
    );
  }

  db.prepare(
    `INSERT INTO delivery_issue_reports
       (grant_id, project_id, user_id, email, issue_type, description)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(grant.id, grant.project_id, user.id, user.email, issueType, description);

  const settings = getSettings();
  const typeLabel = ISSUE_TYPES[issueType];
  const projectLabel = grant.project_title || grant.project_id;
  const tpl = renderSystemTemplate("push_new_issue", {
    siteName: settings.site_name || "源仓",
    projectTitle: projectLabel,
    issueType: typeLabel,
    detail: description,
    contact: `${user.email} (ID ${user.id})`,
  });

  await sendBarkNotification({
    eventKind: "firing",
    title: tpl.subject,
    body: tpl.body.slice(0, 260),
    group: "codenice-issues",
  }).catch(() => {});

  if (settings.notify_email) {
    await sendMail({
      to: settings.notify_email,
      subject: tpl.subject,
      text: tpl.body,
      theme: tpl.theme,
      kind: "system",
    }).catch(() => {});
  }

  return NextResponse.json({
    ok: true,
    message: "反馈已提交，管理员已收到通知并将尽快核查处理！",
  });
}
