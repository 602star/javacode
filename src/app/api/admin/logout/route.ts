import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ADMIN_COOKIE, getSession } from "@/lib/auth";
import { isSecureRequest } from "@/lib/cookie-secure";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  // 先取会话再清 cookie，否则拿不到操作人身份
  const session = await getSession();

  const cookieStore = await cookies();
  // 显式带上同名属性删除，否则在 Secure 属性不一致时可能删不掉
  cookieStore.set(ADMIN_COOKIE, "", {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  if (session) {
    logAdmin(session, "admin.logout", null, null, getClientIp(req));
  }

  return NextResponse.json({ ok: true });
}