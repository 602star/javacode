import { NextRequest, NextResponse } from "next/server";
import {
  getUserSession,
  userCookieOptions,
  userUnauthorized,
} from "@/lib/user-auth";
import { changeUserPassword } from "@/lib/users";
import { signUserToken, USER_COOKIE, USER_SESSION_TTL_MS } from "@/lib/session";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

const checkRate = createGuardedLimiter({
  perIpMax: 10,
  windowMs: 10 * 60 * 1000,
  globalMax: 200,
});

export async function POST(req: NextRequest) {
  const user = await getUserSession();
  if (!user) return userUnauthorized();

  const rl = checkRate(getClientIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: `操作过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { currentPassword?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const result = changeUserPassword(
    user.id,
    String(body.currentPassword ?? ""),
    String(body.newPassword ?? "")
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  const res = NextResponse.json({
    ok: true,
    message: "密码已修改，其他设备上的登录已自动失效",
  });
  // 为当前会话签发新版本号的 cookie，保持本机继续在线
  res.cookies.set(
    USER_COOKIE,
    signUserToken({
      uid: user.id,
      email: user.email,
      ver: result.tokenVersion,
    }),
    userCookieOptions(Math.floor(USER_SESSION_TTL_MS / 1000), isSecureRequest(req))
  );
  return res;
}
