import { noteAccess } from "@/lib/observability/request-context";
import { NextRequest, NextResponse } from "next/server";
import { createUser, touchUserLogin } from "@/lib/users";
import { claimGrantsFromCookies } from "@/lib/grants";
import { signUserToken, USER_COOKIE, USER_SESSION_TTL_MS } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { generateRequestId } from "@/lib/observability/config";
import { recordLoginEvent } from "@/lib/observability/login-audit";
import { verifyCaptcha } from "@/lib/captcha";

// 防批量注册：同 IP 每小时最多 20 次
const checkRate = createGuardedLimiter({
  perIpMax: 20,
  windowMs: 60 * 60 * 1000,
  globalMax: 200,
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkRate(ip);
  if (!rl.ok) {
    return NextResponse.json(
      { error: `操作过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: {
    email?: string;
    password?: string;
    nickname?: string;
    captchaToken?: string;
    captchaCode?: string;
    website?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  // 隐藏蜜罐字段：正常用户留空，自动填表脚本会填充
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return NextResponse.json({ error: "请求被拒绝" }, { status: 400 });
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
      userAgent: req.headers.get("user-agent"),
      requestId: req.headers.get("x-request-id") || generateRequestId(),
    });
    return NextResponse.json({ error: cap.error }, { status: 400 });
  }

  const result = createUser(body.email, body.password, body.nickname);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  noteAccess(req.headers.get("x-request-id"), { action: "register" });
  const user = result.user;
  touchUserLogin(user.id);
  const claimedGrants = claimGrantsFromCookies(user.id, req.cookies.getAll());
  recordLoginEvent({
    actorType: "user",
    userId: user.id,
    identifier: user.email,
    eventType: "register.success",
    result: "success",
    reasonCode: "REGISTER_OK",
    ip,
    userAgent: req.headers.get("user-agent"),
    requestId: req.headers.get("x-request-id") || generateRequestId(),
  });

  const res = NextResponse.json({
    ok: true,
    claimedGrants,
    user: { id: user.id, email: user.email, nickname: user.nickname },
  });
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
