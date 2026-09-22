import { NextRequest, NextResponse } from "next/server";
import { verifyUserLogin, touchUserLogin } from "@/lib/users";
import { signUserToken, USER_COOKIE, USER_SESSION_TTL_MS } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

// 防撞库：同 IP 每分钟最多 8 次登录尝试
const checkRate = createGuardedLimiter({
  perIpMax: 8,
  windowMs: 60 * 1000,
  globalMax: 600,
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

  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const user = verifyUserLogin(body.email, body.password);
  if (!user) {
    // 不区分“邮箱不存在”与“密码错误”，避免账号枚举
    return NextResponse.json({ error: "邮箱或密码不正确" }, { status: 401 });
  }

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
