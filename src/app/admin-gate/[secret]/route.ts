import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_GATE_COOKIE,
  adminGateCookieOptions,
  getAdminSafePath,
  matchAdminSafePath,
  signAdminGateCookie,
} from "@/lib/admin-gate";
import { isSecureRequest } from "@/lib/cookie-secure";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const checkGateRate = createGuardedLimiter({
  perIpMax: 20,
  windowMs: 5 * 60 * 1000,
  globalMax: 400,
});

/** 后台安全入口：/admin-gate/<安全口令> 校验通过后签发 HttpOnly 入口 Cookie 并跳转 /admin/login */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ secret: string }> }
) {
  const ip = getClientIp(req);
  if (!checkGateRate(ip).ok) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const { secret } = await context.params;
  if (!matchAdminSafePath(secret)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const safePath = getAdminSafePath();
  const res = NextResponse.redirect(new URL("/admin/login", req.url));
  res.cookies.set(
    ADMIN_GATE_COOKIE,
    signAdminGateCookie(safePath),
    adminGateCookieOptions(isSecureRequest(req))
  );
  return res;
}
