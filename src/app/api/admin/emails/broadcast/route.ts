import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { sendMail } from "@/lib/mailer";
import { getSettings } from "@/lib/settings";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

const MAX_BROADCAST = 500;

type Recipient = { email: string; nickname: string };

function resolveRecipients(
  audience: string,
  projectId: string
): { recipients: Recipient[]; projectTitle: string } {
  const db = getDb();
  let projectTitle = "";

  if (audience === "project_buyers") {
    if (!projectId) return { recipients: [], projectTitle: "" };
    const proj = db
      .prepare("SELECT title FROM projects WHERE id = ?")
      .get(projectId) as { title: string } | undefined;
    projectTitle = proj?.title || projectId;

    const rows = db
      .prepare(
        `SELECT LOWER(TRIM(COALESCE(u.email, g.email))) AS email,
                MAX(COALESCE(u.nickname, '')) AS nickname
           FROM access_grants g
           LEFT JOIN users u ON u.id = g.user_id
          WHERE g.project_id = ?
            AND g.revoked = 0
            AND COALESCE(u.email, g.email) IS NOT NULL
            AND TRIM(COALESCE(u.email, g.email)) LIKE '%@%'
          GROUP BY LOWER(TRIM(COALESCE(u.email, g.email)))
          LIMIT ?`
      )
      .all(projectId, MAX_BROADCAST) as Recipient[];
    return { recipients: rows, projectTitle };
  }

  if (audience === "all_buyers") {
    const rows = db
      .prepare(
        `SELECT LOWER(TRIM(COALESCE(u.email, g.email))) AS email,
                MAX(COALESCE(u.nickname, '')) AS nickname
           FROM access_grants g
           LEFT JOIN users u ON u.id = g.user_id
          WHERE g.revoked = 0
            AND COALESCE(u.email, g.email) IS NOT NULL
            AND TRIM(COALESCE(u.email, g.email)) LIKE '%@%'
          GROUP BY LOWER(TRIM(COALESCE(u.email, g.email)))
          LIMIT ?`
      )
      .all(MAX_BROADCAST) as Recipient[];
    return { recipients: rows, projectTitle: "" };
  }

  // all_users: 全部正常状态的注册用户
  const rows = db
    .prepare(
      `SELECT LOWER(TRIM(email)) AS email, COALESCE(nickname, '') AS nickname
         FROM users
        WHERE status = 'active' AND email LIKE '%@%'
        GROUP BY LOWER(TRIM(email))
        LIMIT ?`
    )
    .all(MAX_BROADCAST) as Recipient[];
  return { recipients: rows, projectTitle: "" };
}

function renderVars(
  tpl: string,
  vars: {
    siteName: string;
    projectTitle: string;
    email: string;
    nickname: string;
  }
): string {
  return tpl
    .replaceAll("{{siteName}}", vars.siteName)
    .replaceAll("{{projectTitle}}", vars.projectTitle || "精选项目")
    .replaceAll("{{email}}", vars.email)
    .replaceAll("{{nickname}}", vars.nickname || vars.email.split("@")[0] || "同学");
}

/** 预览受众人数与可选项目列表 */
export async function GET(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const audience = req.nextUrl.searchParams.get("audience") || "project_buyers";
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const { recipients, projectTitle } = resolveRecipients(audience, projectId);
  const projects = getDb()
    .prepare("SELECT id, title FROM projects ORDER BY updated_at DESC")
    .all();

  return NextResponse.json({
    count: recipients.length,
    capped: recipients.length >= MAX_BROADCAST,
    sampleEmails: recipients.slice(0, 5).map((r) => r.email),
    projectTitle,
    projects,
  });
}

/** 主动群发通知邮件（异步逐封投递并落库发件箱） */
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: {
    audience?: string;
    projectId?: string;
    subject?: string;
    body?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const audience =
    body.audience === "all_buyers" || body.audience === "all_users"
      ? body.audience
      : "project_buyers";
  const projectId = String(body.projectId ?? "").trim();
  const subjectTpl = String(body.subject ?? "").trim().slice(0, 200);
  const bodyTpl = String(body.body ?? "").trim().slice(0, 10000);

  if (!subjectTpl || !bodyTpl) {
    return NextResponse.json(
      { error: "邮件主题和正文不能为空" },
      { status: 400 }
    );
  }
  if (audience === "project_buyers" && !projectId) {
    return NextResponse.json(
      { error: "请选择目标项目" },
      { status: 400 }
    );
  }

  const { recipients, projectTitle } = resolveRecipients(audience, projectId);
  if (recipients.length === 0) {
    return NextResponse.json(
      { error: "当前筛选条件下没有可发送的收件人邮箱" },
      { status: 400 }
    );
  }

  const settings = getSettings();
  const siteName = settings.site_name || "本站";

  // 后台异步串行投递，避免阻塞接口与触发 SMTP 并发限流
  void (async () => {
    for (const r of recipients) {
      const vars = {
        siteName,
        projectTitle,
        email: r.email,
        nickname: r.nickname,
      };
      await sendMail({
        to: r.email,
        subject: renderVars(subjectTpl, vars),
        text: renderVars(bodyTpl, vars),
      }).catch(() => {});
    }
  })();

  const audienceLabel =
    audience === "project_buyers"
      ? `项目「${projectTitle}」已购用户`
      : audience === "all_buyers"
        ? "全部已购用户"
        : "全部活跃注册用户";

  logAdmin(
    session,
    "email.broadcast",
    `${recipients.length} 人`,
    `发起邮件群发（${audienceLabel}，主题：${subjectTpl}）`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    queued: recipients.length,
    message: `已将 ${recipients.length} 封通知加入发送队列，可在「发件箱」查看实时投递状态`,
  });
}
