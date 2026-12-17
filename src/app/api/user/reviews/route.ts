import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { getUserSession, userUnauthorized } from "@/lib/user-auth";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

const checkRate = createGuardedLimiter({
  perIpMax: 10,
  windowMs: 15 * 60 * 1000,
  globalMax: 200,
});

/** 已购用户发表/更新项目真实评价（必须持有该项目未撤销的凭证） */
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

  let body: { projectId?: string; rating?: number; content?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const projectId = String(body.projectId ?? "").trim();
  const rating = Math.floor(Number(body.rating ?? 5));
  const content = String(body.content ?? "").trim().slice(0, 500);
  if (!projectId) {
    return NextResponse.json({ error: "缺少项目 ID" }, { status: 400 });
  }
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "评分必须为 1~5 星" }, { status: 400 });
  }
  if (content.length < 4) {
    return NextResponse.json({ error: "评价内容至少 4 个字" }, { status: 400 });
  }

  const db = getDb();
  const grant = db
    .prepare(
      `SELECT id FROM access_grants
        WHERE user_id = ? AND project_id = ? AND revoked = 0
        ORDER BY id DESC LIMIT 1`
    )
    .get(user.id, projectId) as { id: number } | undefined;

  if (!grant) {
    return NextResponse.json(
      { error: "仅已兑换该项目的用户可发表真实评价" },
      { status: 403 }
    );
  }

  const existingReview = db
    .prepare(
      `SELECT id, status FROM project_reviews
        WHERE project_id = ? AND user_id = ?`
    )
    .get(projectId, user.id) as { id: number; status: string } | undefined;

  if (existingReview && existingReview.status === "hidden") {
    return NextResponse.json(
      { error: "该评价已被管理员隐藏，无法重新发布，如有疑问请联系客服" },
      { status: 403 }
    );
  }

  const maskedEmail = user.email.replace(/^(.{2}).+(@.+)$/, "$1***$2");
  const authorName = (user.nickname || maskedEmail).slice(0, 32);

  db.prepare(
    `INSERT INTO project_reviews (project_id, user_id, grant_id, rating, content, author_name, status)
     VALUES (?, ?, ?, ?, ?, ?, 'published')
     ON CONFLICT(project_id, user_id) DO UPDATE SET
       rating = excluded.rating,
       content = excluded.content,
       author_name = excluded.author_name,
       status = 'published',
       admin_reply = NULL,
       admin_reply_at = NULL,
       created_at = datetime('now','localtime')`
  ).run(projectId, user.id, grant.id, rating, content, authorName);

  revalidatePath(`/project/${projectId}`);
  return NextResponse.json({
    ok: true,
    message: existingReview
      ? "评价已更新，感谢你的真实反馈！"
      : "评价已发布，感谢你的真实反馈！",
  });
}
