import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { verifyPassword, signToken } from "@/lib/crypto";
import { ADMIN_COOKIE } from "@/lib/auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { logAdmin, logAnonymous } from "@/lib/admin-log";

// 防暴力破解：同一 IP 5 分钟 8 次；全站兜底 5 分钟 300 次
// （后者用于抵御伪造 X-Forwarded-For 轮换 IP 的情况）
const checkRate = createGuardedLimiter({
  perIpMax: 8,
  windowMs: 5 * 60 * 1000,
  globalMax: 300,
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  const rl = checkRate(ip);
  if (!rl.ok) {
    return NextResponse.json(
      { error: `尝试次数过多，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const username = String(body?.username ?? "").trim();
  const password = String(body?.password ?? "");
  if (!username || !password) {
    return NextResponse.json(
      { error: "请输入用户名和密码" },
      { status: 400 }
    );
  }

  const db = getDb();
  const admin = db
    .prepare("SELECT * FROM admins WHERE username = ?")
    .get(username) as
    | {
        id: number;
        username: string;
        password_hash: string;
        role: string;
        status: string;
        token_version: number | null;
      }
    | undefined;

  if (!admin || !verifyPassword(password, admin.password_hash)) {
    // 记录失败尝试：这是排查暴力破解的唯一线索。
    // 生产环境只落 IP，不落用户输入的用户名，避免日志里堆积无关字符串。
    logAnonymous(
      process.env.NODE_ENV === "production" ? null : username,
      "admin.login_failed",
      null,
      "密码错误或账号不存在",
      ip
    );
    return NextResponse.json(
      { error: "用户名或密码错误" },
      { status: 401 }
    );
  }

  // 停用账号不允许登录（与 getSession 的校验保持一致）。
  // 关键：响应文案与状态码必须与「密码错误」完全一致，否则等于告诉攻击者
  // 「该用户名真实存在且密码已猜对」——与上面的统一文案策略自相矛盾。
  // 账号确实被停用这一信息，通过审计日志与邮件通知账号持有人，不回显给请求方。
  if (admin.status !== "active") {
    logAnonymous(admin.username, "admin.login_failed", null, "账号已停用", ip);
    return NextResponse.json(
      { error: "用户名或密码错误" },
      { status: 401 }
    );
  }

  const token = signToken({
    id: admin.id,
    username: admin.username,
    ver: admin.token_version ?? 0,
  });
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    // 按请求真实协议判定，避免 HTTP 部署下浏览器丢弃 cookie
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 3600,
  });

  db.prepare(
    "UPDATE admins SET last_login_at = datetime('now','localtime'), last_login_ip = ? WHERE id = ?"
  ).run(ip, admin.id);

  logAdmin(
    { id: admin.id, username: admin.username, exp: 0 },
    "admin.login",
    null,
    admin.role === "super" ? "超级管理员登录" : "管理员登录",
    ip
  );

  return NextResponse.json({ ok: true, username: admin.username });
}
