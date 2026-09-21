import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";

/**
 * 单个用户的完整画像：基本信息 + 兑换 + 下载 + 交付凭证。
 * 三张关联表各取最近若干条，避免页面被超长历史拖慢。
 */
const PER_SECTION = 50;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const userId = Number(id);
  if (!Number.isFinite(userId)) {
    return NextResponse.json({ error: "无效的用户 ID" }, { status: 400 });
  }

  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, email, nickname, status, created_at, last_login_at
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: number;
        email: string;
        nickname: string | null;
        status: string;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!user) {
    return NextResponse.json({ error: "用户不存在" }, { status: 404 });
  }

  // 兑换记录：按邮箱关联（兑换时用户可能尚未注册）
  const redeems = db
    .prepare(
      `SELECT id, code, project_id, ip, result, created_at
       FROM redeem_logs WHERE email = ? ORDER BY id DESC LIMIT ?`
    )
    .all(user.email, PER_SECTION);

  // 下载记录
  const downloads = db
    .prepare(
      `SELECT id, project_id, ip, user_agent, result, created_at
       FROM download_logs WHERE user_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(userId, PER_SECTION);

  // 交付凭证
  const grants = db
    .prepare(
      `SELECT id, project_id, code, max_downloads, download_count,
              expires_at, revoked, created_at, last_download_at
       FROM access_grants WHERE user_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(userId, PER_SECTION);

  // 汇总计数（不受 PER_SECTION 限制）
  const counts = {
    redeems: (
      db
        .prepare("SELECT COUNT(*) AS c FROM redeem_logs WHERE email = ?")
        .get(user.email) as { c: number }
    ).c,
    downloads: (
      db
        .prepare("SELECT COUNT(*) AS c FROM download_logs WHERE user_id = ?")
        .get(userId) as { c: number }
    ).c,
    grants: (
      db
        .prepare("SELECT COUNT(*) AS c FROM access_grants WHERE user_id = ?")
        .get(userId) as { c: number }
    ).c,
  };

  return NextResponse.json({
    user,
    redeems,
    downloads,
    grants,
    counts,
    truncated: {
      redeems: counts.redeems > PER_SECTION,
      downloads: counts.downloads > PER_SECTION,
      grants: counts.grants > PER_SECTION,
    },
  });
}