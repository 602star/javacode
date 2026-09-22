import { NextRequest, NextResponse } from "next/server";
import { createUser, touchUserLogin } from "@/lib/users";
import { signUserToken, USER_COOKIE, USER_SESSION_TTL_MS } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { getDb } from "@/lib/db";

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

  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, email: user.email, nickname: user.nickname },
  });
  res.cookies.set(
    USER_COOKIE,
    signUserToken({ uid: user.id, email: user.email }),
    userCookieOptions(Math.floor(USER_SESSION_TTL_MS / 1000), isSecureRequest(req))
  );
  return res;
}

// 供注册页做实时校验（可选）
export async function GET(req: NextRequest) {
  const email = (req.nextUrl.searchParams.get("email") ?? "").trim().toLowerCase();
  if (!email) return NextResponse.json({ taken: false });
  const row = getDb()
    .prepare("SELECT id FROM users WHERE email = ?")
    .get(email) as { id: number } | undefined;
  return NextResponse.json({ taken: Boolean(row) });
}
