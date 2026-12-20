import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireOperator } from "@/lib/auth";
import { sendMail } from "@/lib/mailer";
import { renderSystemTemplate } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import {
  addInternalLog,
  listInternalLogs,
  createProjectChangelog,
  deleteProjectChangelog,
  findProjectMeta,
  listProjectBuyerEmails,
  listProjectChangelogs,
  setChangelogNotifiedCount,
} from "@/lib/projects-repo";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const { id } = await params;
  return NextResponse.json({ changelogs: listProjectChangelogs(id), internalLogs: listInternalLogs(id) });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const project = findProjectMeta(id);
  if (!project) {
    return NextResponse.json({ error: "项目不存在" }, { status: 404 });
  }

  let body: { internalNote?: string; version?: string; content?: string; notifyBuyers?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  if (body.internalNote !== undefined) {
    const note = String(body.internalNote).trim();
    if (!note || note.length > 2000) {
      return NextResponse.json({ error: "内部日志须为 1 至 2000 字" }, { status: 400 });
    }
    addInternalLog(id, session.username, note);
    return NextResponse.json({ internalLogs: listInternalLogs(id) });
  }

  const version = String(body.version ?? "").trim().slice(0, 40);
  const content = String(body.content ?? "").trim().slice(0, 2000);
  if (!version || !content) {
    return NextResponse.json({ error: "版本号和更新内容不能为空" }, { status: 400 });
  }

  const changelogId = createProjectChangelog(id, version, content);

  let notified = 0;
  if (body.notifyBuyers) {
    const validEmails = listProjectBuyerEmails(id);
    const settings = getSettings();
    const base = getSiteUrl(req.nextUrl.origin);
    const tpl = renderSystemTemplate("sys_changelog_notify", {
      siteName: settings.site_name || "源仓",
      projectTitle: project.title,
      version,
      changelog: content,
      redeemUrl: `${base}/account`,
    });

    notified = validEmails.length;
    setChangelogNotifiedCount(changelogId, notified);

    // 异步分批发送（每批 5 封），避免大销量项目同步群发阻塞请求导致 504 超时
    if (validEmails.length > 0) {
      setImmediate(async () => {
        const BATCH = 5;
        for (let i = 0; i < validEmails.length; i += BATCH) {
          const slice = validEmails.slice(i, i + BATCH);
          await Promise.allSettled(
            slice.map((to) =>
              sendMail({
                to,
                subject: tpl.subject,
                text: tpl.body,
                theme: tpl.theme,
                kind: "system",
              })
            )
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
  deleteProjectChangelog(id, logId);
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
