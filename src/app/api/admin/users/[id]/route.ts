import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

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

  // 兑换记录：按邮箱关联并带出项目标题
  const redeems = db
    .prepare(
      `SELECT r.id, r.code, r.project_id, p.title AS project_title, r.ip, r.result, r.created_at
         FROM redeem_logs r
         LEFT JOIN projects p ON p.id = r.project_id
        WHERE r.email = ? ORDER BY r.id DESC LIMIT ?`
    )
    .all(user.email, PER_SECTION);

  // 下载记录（含渠道与下载项）
  const downloads = db
    .prepare(
      `SELECT d.id, d.project_id, p.title AS project_title, d.channel, d.item_label, d.ip, d.user_agent, d.result, d.created_at
         FROM download_logs d
         LEFT JOIN projects p ON p.id = d.project_id
        WHERE d.user_id = ? ORDER BY d.id DESC LIMIT ?`
    )
    .all(userId, PER_SECTION);

  // 交付凭证（带项目标题与多文件独立计次状态）
  const grants = db
    .prepare(
      `SELECT g.id, g.project_id, p.title AS project_title, g.code, g.max_downloads, g.download_count,
              g.expires_at, g.revoked, g.created_at, g.last_download_at,
              CASE
                WHEN g.revoked = 1 THEN 'revoked'
                WHEN g.expires_at IS NOT NULL AND g.expires_at <= datetime('now','localtime') THEN 'expired'
                WHEN g.max_downloads > 0 AND (
                  EXISTS (SELECT 1 FROM grant_item_downloads gid WHERE gid.grant_id = g.id AND gid.download_count >= g.max_downloads)
                  OR (NOT EXISTS (SELECT 1 FROM grant_item_downloads gid0 WHERE gid0.grant_id = g.id) AND g.download_count >= g.max_downloads)
                ) THEN 'exhausted'
                ELSE 'active'
              END AS status
         FROM access_grants g
         LEFT JOIN projects p ON p.id = g.project_id
        WHERE g.user_id = ? ORDER BY g.id DESC LIMIT ?`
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

/**
 * 启用 / 禁用用户。
 *
 * 后台 UI 一直调用本接口，但此前该路由只导出了 GET，
 * 导致「禁用」「启用」实际返回 405、静默失败（前端不检查 res.ok）。
 * 这里补齐，并让禁用联动冻结其名下凭证 —— 否则被禁用的账号
 * 仍能用既有 token 继续下载。
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const { id } = await params;
  const userId = Number(id);
  if (!Number.isFinite(userId)) {
    return NextResponse.json({ error: "无效的用户 ID" }, { status: 400 });
  }

  let body: { status?: string; action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const row = db
    .prepare("SELECT id, email FROM users WHERE id = ?")
    .get(userId) as { id: number; email: string } | undefined;
  if (!row) {
    return NextResponse.json({ error: "用户不存在" }, { status: 404 });
  }

  // 管理员重置前台用户密码（无 SMTP 时的售后兜底，自动递增 token_version 踢掉旧会话）
  if (body.action === "reset_password") {
    const tempPassword = randomBytes(9).toString("base64url").slice(0, 12);
    const hash = hashPassword(tempPassword);
    db.prepare(
      "UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?"
    ).run(hash, userId);
    logAdmin(
      session,
      "user.reset_password",
      row.email,
      `管理员重置了用户「${row.email}」的登录密码并失效旧会话`,
      getClientIp(req),
      "warn"
    );
    return NextResponse.json({ ok: true, tempPassword });
  }

  if (body.status !== "active" && body.status !== "banned") {
    return NextResponse.json({ error: "未知状态" }, { status: 400 });
  }

  db.transaction(() => {
    db.prepare("UPDATE users SET status = ? WHERE id = ?").run(body.status, userId);
    // 禁用即冻结其全部有效凭证；启用不自动解冻（由管理员按需恢复），
    // 避免「先禁用再启用」意外放行此前被单独撤销的凭证。
    if (body.status === "banned") {
      db.prepare(
        "UPDATE access_grants SET revoked = 1 WHERE user_id = ? AND revoked = 0"
      ).run(userId);
    }
  })();

  const banned = body.status === "banned";
  logAdmin(
    session,
    banned ? "user.disable" : "user.enable",
    row.email,
    `${banned ? "禁用" : "启用"}了用户「${row.email}」`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}

/**
 * 删除用户。
 *
 * 与后台确认文案一致：其名下下载凭证一并撤销（已发出的链接立即失效），
 * 历史下载日志保留但解绑用户引用，避免出现指向不存在用户的孤儿记录。
 */
export async function DELETE(
  req: NextRequest,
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
  const row = db
    .prepare("SELECT id, email FROM users WHERE id = ?")
    .get(userId) as { id: number; email: string } | undefined;
  if (!row) {
    return NextResponse.json({ error: "用户不存在" }, { status: 404 });
  }

  db.transaction(() => {
    // 先撤销凭证再删用户：撤销后 token 立即失效（下载路由只认 revoked 字段）
    db.prepare(
      "UPDATE access_grants SET revoked = 1, user_id = NULL WHERE user_id = ?"
    ).run(userId);
    // 下载日志保留历史，仅解绑用户引用
    db.prepare("UPDATE download_logs SET user_id = NULL WHERE user_id = ?").run(
      userId
    );
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  })();

  logAdmin(
    session,
    "user.delete",
    row.email,
    `删除用户「${row.email}」并撤销其名下凭证`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}