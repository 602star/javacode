import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { verifyPassword, signToken } from "@/lib/crypto";
import { ADMIN_COOKIE } from "@/lib/auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { logAdmin, logAnonymous } from "@/lib/admin-log";
import { generateRequestId } from "@/lib/observability/config";
import { recordLoginEvent } from "@/lib/observability/login-audit";
import { httpMetrics } from "@/lib/observability/http-metrics";
import { ADMIN_GATE_COOKIE, getAdminSafePath, verifyAdminGateToken } from "@/lib/admin-gate";
import { verifyCaptcha } from "@/lib/captcha";

// 防暴力破解：同一 IP 5 分钟 8 次；全站兜底 5 分钟 300 次
// （后者用于抵御伪造 X-Forwarded-For 轮换 IP 的情况）
const checkRate = createGuardedLimiter({
  perIpMax: 8,
  windowMs: 5 * 60 * 1000,
  globalMax: 300,
});

export async function POST(req: NextRequest) {
  const started = Date.now();
  const requestId = req.headers.get("x-request-id") || generateRequestId();
  const ip = getClientIp(req);
  const ua = req.headers.get("user-agent");

  // 后台安全入口校验：配置了 admin_safe_path 且未持有效入口 Cookie 时直接伪装 404
  const safePath = getAdminSafePath();
  if (safePath && !verifyAdminGateToken(req.cookies.get(ADMIN_GATE_COOKIE)?.value, safePath)) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const finish = (status: number, body: Record<string, unknown>, errorCode?: string) => {
    httpMetrics.record({
      method: "POST",
      path: "/api/admin/login",
      status,
      durationMs: Date.now() - started,
      requestId,
      ip,
      userAgent: ua,
      errorCode: errorCode ?? null,
      message: typeof body.error === "string" ? body.error : null,
    });
    return NextResponse.json(body, {
      status,
      headers: { "X-Request-Id": requestId },
    });
  };

  const rl = checkRate(ip);
  if (!rl.ok) {
    recordLoginEvent({
      actorType: "admin",
      eventType: "login.blocked",
      result: "blocked",
      reasonCode: "RATE_LIMITED",
      ip,
      userAgent: ua,
      requestId,
    });
    return finish(429, { error: `尝试次数过多，请 ${rl.retryAfterSec} 秒后再试` }, "RATE_LIMITED");
  }

  let body: {
    username?: string;
    password?: string;
    captchaToken?: string;
    captchaCode?: string;
  };
  try {
    body = await req.json();
  } catch {
    return finish(400, { error: "请求格式错误" }, "INVALID_PAYLOAD");
  }

  const cap = verifyCaptcha(body.captchaToken, body.captchaCode);
  if (!cap.ok) {
    recordLoginEvent({
      actorType: "admin",
      identifier: body.username ?? null,
      eventType: "login.blocked",
      result: "blocked",
      reasonCode: "CAPTCHA_INVALID",
      ip,
      userAgent: ua,
      requestId,
    });
    return finish(400, { error: cap.error }, "CAPTCHA_INVALID");
  }

  const username = String(body?.username ?? "").trim();
  const password = String(body?.password ?? "");
  if (!username || !password) {
    return finish(400, { error: "请输入用户名和密码" }, "INVALID_PAYLOAD");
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
    logAnonymous(
      process.env.NODE_ENV === "production" ? null : username,
      "admin.login_failed",
      null,
      "密码错误或账号不存在",
      ip,
      "danger",
      { requestId, result: "failure" }
    );
    recordLoginEvent({
      actorType: "admin",
      userId: admin?.id ?? null,
      identifier: username,
      eventType: "login.failure",
      result: "failure",
      reasonCode: "BAD_CREDENTIALS",
      ip,
      userAgent: ua,
      requestId,
    });
    return finish(401, { error: "用户名或密码错误" }, "BAD_CREDENTIALS");
  }

  if (admin.status !== "active") {
    logAnonymous(admin.username, "admin.login_failed", null, "账号已停用", ip, "danger", {
      requestId,
      result: "failure",
    });
    recordLoginEvent({
      actorType: "admin",
      userId: admin.id,
      identifier: admin.username,
      eventType: "login.blocked",
      result: "blocked",
      reasonCode: "ACCOUNT_DISABLED",
      ip,
      userAgent: ua,
      requestId,
    });
    return finish(401, { error: "用户名或密码错误" }, "ACCOUNT_DISABLED");
  }

  const token = signToken({
    id: admin.id,
    username: admin.username,
    ver: admin.token_version ?? 0,
  });
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE, token, {
    httpOnly: true,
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
    ip,
    "info",
    { requestId, result: "success" }
  );
  recordLoginEvent({
    actorType: "admin",
    userId: admin.id,
    identifier: admin.username,
    eventType: "login.success",
    result: "success",
    reasonCode: "OK",
    ip,
    userAgent: ua,
    requestId,
  });

  return finish(200, { ok: true, username: admin.username });
}
