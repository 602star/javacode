import { NextRequest, NextResponse } from "next/server";
import { getUserSession, userUnauthorized } from "@/lib/user-auth";
import { claimGrantByCode } from "@/lib/grants";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

// 防止枚举他人已核销的未绑定兑换码
const checkRate = createGuardedLimiter({
  perIpMax: 8,
  windowMs: 60 * 1000,
  globalMax: 200,
});

export async function POST(req: NextRequest) {
  const user = await getUserSession();
  if (!user) return userUnauthorized();

  const rl = checkRate(getClientIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: `尝试次数过多，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { code?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const res = claimGrantByCode(user.id, String(body.code ?? ""));
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }
  return NextResponse.json(res);
}
