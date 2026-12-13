import { NextRequest, NextResponse } from "next/server";
import { consumePasswordResetToken } from "@/lib/users";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

const checkRate = createGuardedLimiter({
  perIpMax: 10,
  windowMs: 15 * 60 * 1000,
  globalMax: 200,
});

export async function POST(req: NextRequest) {
  const rl = checkRate(getClientIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { token?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const res = consumePasswordResetToken(
    String(body.token ?? ""),
    String(body.newPassword ?? "")
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    message: "密码已重置，请使用新密码登录",
  });
}
