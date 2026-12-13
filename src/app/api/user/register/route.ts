import { NextRequest, NextResponse } from "next/server";
import { createUser, touchUserLogin, isValidEmail } from "@/lib/users";
import { claimGrantsFromCookies } from "@/lib/grants";
import { signUserToken, USER_COOKIE, USER_SESSION_TTL_MS } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { getDb } from "@/lib/db";
import { generateRequestId } from "@/lib/observability/config";
import { recordLoginEvent } from "@/lib/observability/login-audit";

// 防批量注册：同 IP 每小时最多 20 次
const checkRate = createGuardedLimiter({
  perIpMax: 20,
  windowMs: 60 * 60 * 1000,
  globalMax: 200,
});

// 邮箱占用查询：独立限流，避免被用来批量枚举已注册邮箱
const checkEmailRate = createGuardedLimiter({
  perIpMax: 30,
  windowMs: 60 * 1000,
  globalMax: 600,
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

  let body: { email?: string; password?: string; nickname?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const result = createUser(body.email, body.password, body.nickname);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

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

// 供注册页做实时校验（可选）。
// 必须限流 + 校验格式：否则可批量探测「某邮箱是否已在本站注册」，
// 用于精准钓鱼（本站本身会发兑换通知邮件，冒充可信度很高）。
export async function GET(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkEmailRate(ip);
  if (!rl.ok) {
    return NextResponse.json({ taken: false }, { status: 429 });
  }
  const email = (req.nextUrl.searchParams.get("email") ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) return NextResponse.json({ taken: false });
  const row = getDb()
    .prepare("SELECT id FROM users WHERE email = ?")
    .get(email) as { id: number } | undefined;
  return NextResponse.json({ taken: Boolean(row) });
}
