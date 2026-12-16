import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireSuper } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

type Target = {
  id: number;
  username: string;
  role: string;
  status: string;
};

/** 统计仍处于启用状态的超管数量 */
function activeSuperCount(db: ReturnType<typeof getDb>): number {
  return (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM admins WHERE role = 'super' AND status = 'active'"
      )
      .get() as { c: number }
  ).c;
}

function findTarget(db: ReturnType<typeof getDb>, id: number): Target | undefined {
  return db
    .prepare("SELECT id, username, role, status FROM admins WHERE id = ?")
    .get(id) as Target | undefined;
}

/**
 * PATCH 支持四种操作：
 *   { status: "active" | "disabled" }  启用 / 停用
 *   { role: "super" | "admin" }        调整角色
 *   { password: "..." }                重置密码（超管代改）
 *
 * 统一在这里做「不把自己锁在门外」的校验。
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const targetId = Number(id);
  const db = getDb();
  const target = findTarget(db, targetId);
  if (!target) {
    return NextResponse.json({ error: "管理员不存在" }, { status: 404 });
  }

  let body: { status?: string; role?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ip = getClientIp(req);

  // —— 重置密码 ——
  if (typeof body.password === "string") {
    const pwd = body.password;
    if (pwd.length < 6) {
      return NextResponse.json({ error: "密码至少 6 位" }, { status: 400 });
    }
    // 重置密码同时自增 token_version：作废该账号此前签发的所有会话
    db.prepare(
      "UPDATE admins SET password_hash = ?, token_version = token_version + 1 WHERE id = ?"
    ).run(hashPassword(pwd), targetId);
    logAdmin(
      session,
      "admin.reset_password",
      target.username,
      `重置了「${target.username}」的密码`,
      ip
    );
    return NextResponse.json({ ok: true });
  }

  // —— 启用 / 停用 ——
  if (body.status === "active" || body.status === "disabled") {
    if (targetId === session.id) {
      return NextResponse.json(
        { error: "不能停用当前登录的账号" },
        { status: 400 }
      );
    }
    // 停用最后一个启用的超管 → 后台将失去管理员管理入口
    if (
      body.status === "disabled" &&
      target.role === "super" &&
      activeSuperCount(db) <= 1
    ) {
      return NextResponse.json(
        { error: "至少保留一个启用的超级管理员" },
        { status: 400 }
      );
    }
    db.prepare("UPDATE admins SET status = ? WHERE id = ?").run(
      body.status,
      targetId
    );
    const enabled = body.status === "active";
    logAdmin(
      session,
      enabled ? "admin.enable" : "admin.disable",
      target.username,
      `${enabled ? "启用" : "停用"}了「${target.username}」`,
      ip
    );
    return NextResponse.json({ ok: true });
  }

  // —— 调整角色 ——
  if (body.role === "super" || body.role === "admin" || body.role === "support") {
    if (targetId === session.id && body.role !== "super") {
      return NextResponse.json(
        { error: "不能把自己降级，请让其他超级管理员操作" },
        { status: 400 }
      );
    }
    if (
      body.role !== "super" &&
      target.role === "super" &&
      activeSuperCount(db) <= 1
    ) {
      return NextResponse.json(
        { error: "至少保留一个启用的超级管理员" },
        { status: 400 }
      );
    }
    db.prepare("UPDATE admins SET role = ? WHERE id = ?").run(body.role, targetId);
    const roleLabel =
      body.role === "super"
        ? "超级管理员"
        : body.role === "support"
          ? "售后客服"
          : "普通管理员";
    logAdmin(
      session,
      "admin.role_change",
      target.username,
      `「${target.username}」角色改为 ${roleLabel}`,
      ip
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "没有可执行的变更" }, { status: 400 });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const { id } = await params;
  const targetId = Number(id);
  const db = getDb();

  if (targetId === session.id) {
    return NextResponse.json(
      { error: "不能删除当前登录的账号" },
      { status: 400 }
    );
  }

  const target = findTarget(db, targetId);
  if (!target) {
    return NextResponse.json({ error: "管理员不存在" }, { status: 404 });
  }

  // 删掉最后一个启用的超管同样会锁死后台
  if (target.role === "super" && target.status === "active" && activeSuperCount(db) <= 1) {
    return NextResponse.json(
      { error: "至少保留一个启用的超级管理员" },
      { status: 400 }
    );
  }

  db.prepare("DELETE FROM admins WHERE id = ?").run(targetId);
  logAdmin(
    session,
    "admin.delete",
    target.username,
    `删除了管理员「${target.username}」`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true });
}