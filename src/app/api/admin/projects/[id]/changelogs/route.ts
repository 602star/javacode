import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { sendMail } from "@/lib/mailer";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const rows = getDb()
    .prepare(
      `SELECT id, project_id, version, content, notified_count, created_at
         FROM project_changelogs
        WHERE project_id = ?
        ORDER BY id DESC`
    )
    .all(id);
  return NextResponse.json({ changelogs: rows });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const db = getDb();
  const project = db
    .prepare("SELECT id, title FROM projects WHERE id = ?")
    .get(id) as { id: string; title: string } | undefined;
  if (!project) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  let body: { version?: string; content?: string; notifyBuyers?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const version = String(body.version ?? "").trim().slice(0, 40);
  const content = String(body.content ?? "").trim().slice(0, 2000);
  if (!version || !content) {
    return NextResponse.json({ error: "版本号和更新内容不能为空" }, { status: 400 });
  }

  // 顺手刷新项目 updated_at
  const today = new Date().toISOString().slice(0, 10);
  const info = db
    .prepare(
      "INSERT INTO project_changelogs (project_id, version, content) VALUES (?, ?, ?)"
    )
    .run(id, version, content);
  const changelogId = Number(info.lastInsertRowid);
  db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(today, id);

  let notified = 0;
  if (body.notifyBuyers) {
    // 收集该项目全部有效凭证对应的去重邮箱（账号邮箱 + 兑换时填写的邮箱）
    const recipients = db
      .prepare(
        `SELECT DISTINCT LOWER(COALESCE(u.email, g.email)) AS email
           FROM access_grants g
           LEFT JOIN users u ON u.id = g.user_id
          WHERE g.project_id = ?
            AND g.revoked = 0
            AND COALESCE(u.email, g.email) IS NOT NULL
            AND COALESCE(u.email, g.email) != ''`
      )
      .all(id) as Array<{ email: string }>;

    const settings = getSettings();
    const base = getSiteUrl(req.nextUrl.origin);
    const subject = `【${settings.site_name}】你已购的项目「${project.title}」已更新至 ${version}`;
    const text = [
      `你此前兑换的项目「${project.title}」发布了新版本 ${version}：`,
      "",
      content,
      "",
      `登录「我的兑换」即可获取最新交付内容：${base}/account`,
      `项目详情页：${base}/project/${project.id}`,
    ].join("\n");

    const validEmails = recipients.map((r) => r.email).filter(Boolean);
    notified = validEmails.length;
    db.prepare("UPDATE project_changelogs SET notified_count = ? WHERE id = ?").run(
      notified,
      changelogId
    );

    // 异步分批发送（每批 5 封），避免大销量项目同步群发阻塞请求导致 504 超时与重复重试
    if (validEmails.length > 0) {
      setImmediate(async () => {
        const BATCH = 5;
        for (let i = 0; i < validEmails.length; i += BATCH) {
          const slice = validEmails.slice(i, i + BATCH);
          await Promise.allSettled(
            slice.map((to) => sendMail({ to, subject, text }))
          );
        }
      });
    }
  }

  logAdmin(
    session,
    "project.changelog",
    id,
    `发布更新日志 ${version}${body.notifyBuyers ? `（已通知 ${notified} 位已购用户）` : ""}`,
    getClientIp(req)
  );
  revalidatePath(`/project/${id}`);
  revalidatePath("/account");
  return NextResponse.json({ ok: true, id: changelogId, notified });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const logId = Number(req.nextUrl.searchParams.get("logId") ?? 0);
  if (!Number.isFinite(logId) || logId <= 0) {
    return NextResponse.json({ error: "缺少 logId" }, { status: 400 });
  }
  getDb()
    .prepare("DELETE FROM project_changelogs WHERE id = ? AND project_id = ?")
    .run(logId, id);
  logAdmin(
    session,
    "project.changelog_delete",
    id,
    `删除更新日志 #${logId}`,
    getClientIp(req)
  );
  revalidatePath(`/project/${id}`);
  revalidatePath("/account");
  return NextResponse.json({ ok: true });
}
