import { NextRequest, NextResponse } from "next/server";
import { verifyUserLogin, touchUserLogin } from "@/lib/users";
import { claimGrantsFromCookies } from "@/lib/grants";
import { signUserToken, USER_COOKIE, USER_SESSION_TTL_MS } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { isIpBlocked } from "@/lib/ip-block";
import { generateRequestId } from "@/lib/observability/config";
import { recordLoginEvent } from "@/lib/observability/login-audit";
import { httpMetrics } from "@/lib/observability/http-metrics";
import { verifyCaptcha } from "@/lib/captcha";

// 防撞库：同 IP 每分钟最多 8 次登录尝试
const checkRate = createGuardedLimiter({
  perIpMax: 8,
  windowMs: 60 * 1000,
  globalMax: 600,
});

export async function POST(req: NextRequest) {
  const started = Date.now();
  const requestId = req.headers.get("x-request-id") || generateRequestId();
  const ip = getClientIp(req);
  const ua = req.headers.get("user-agent");
  if (isIpBlocked(ip)) {
    return NextResponse.json(
      { error: "当前 IP 已被限制访问" },
      { status: 403, headers: { "X-Request-Id": requestId } }
    );
  }

  const track = (status: number, errorCode?: string, message?: string) => {
    httpMetrics.record({
      method: "POST",
      path: "/api/user/login",
      status,
      durationMs: Date.now() - started,
      requestId,
      ip,
      userAgent: ua,
      errorCode: errorCode ?? null,
      message: message ?? null,
    });
  };

  const rl = checkRate(ip);
  if (!rl.ok) {
    recordLoginEvent({
      actorType: "user",
      eventType: "login.blocked",
      result: "blocked",
      reasonCode: "RATE_LIMITED",
      ip,
      userAgent: ua,
      requestId,
    });
    const msg = `尝试次数过多，请 ${rl.retryAfterSec} 秒后再试`;
    track(429, "RATE_LIMITED", msg);
    return NextResponse.json({ error: msg }, { status: 429, headers: { "X-Request-Id": requestId } });
  }

  let body: {
    email?: string;
    password?: string;
    captchaToken?: string;
    captchaCode?: string;
  };
  try {
    body = await req.json();
  } catch {
    track(400, "INVALID_PAYLOAD", "请求格式错误");
    return NextResponse.json({ error: "请求格式错误" }, { status: 400, headers: { "X-Request-Id": requestId } });
  }

  const cap = verifyCaptcha(body.captchaToken, body.captchaCode);
  if (!cap.ok) {
    recordLoginEvent({
      actorType: "user",
      identifier: body.email ?? null,
      eventType: "login.blocked",
      result: "blocked",
      reasonCode: "CAPTCHA_INVALID",
      ip,
      userAgent: ua,
      requestId,
    });
    track(400, "CAPTCHA_INVALID", cap.error);
    return NextResponse.json({ error: cap.error }, { status: 400, headers: { "X-Request-Id": requestId } });
  }

  const user = verifyUserLogin(body.email, body.password);
  if (!user) {
    recordLoginEvent({
      actorType: "user",
      identifier: body.email ?? null,
      eventType: "login.failure",
      result: "failure",
      reasonCode: "BAD_CREDENTIALS",
      ip,
      userAgent: ua,
      requestId,
    });
    track(401, "BAD_CREDENTIALS", "邮箱或密码不正确");
    return NextResponse.json(
      { error: "邮箱或密码不正确" },
      { status: 401, headers: { "X-Request-Id": requestId } }
    );
  }

  touchUserLogin(user.id);
  // 仅归集本机浏览器 Cookie 中的未绑定凭证；
  // 未经邮箱所有权验证前，禁止按邮箱自动归集访客凭证，防止他人用买家邮箱注册后劫持已购资源。
  const claimedGrants = claimGrantsFromCookies(user.id, req.cookies.getAll());
  recordLoginEvent({
    actorType: "user",
    userId: user.id,
    identifier: user.email,
    eventType: "login.success",
    result: "success",
    reasonCode: "OK",
    ip,
    userAgent: ua,
    requestId,
  });
  track(200);

  const res = NextResponse.json(
    {
      ok: true,
      claimedGrants,
      user: { id: user.id, email: user.email, nickname: user.nickname },
    },
    { headers: { "X-Request-Id": requestId } }
  );
  res.cookies.set(
    USER_COOKIE,
    signUserToken({
      uid: user.id,
      email: user.email,
      ver: user.token_version ?? 0,
    }),
    userCookieOptions(Math.floor(USER_SESSION_TTL_MS / 1000), isSecureRequest(req))
  );
  return res;
}
