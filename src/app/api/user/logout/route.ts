import { NextRequest, NextResponse } from "next/server";
import { USER_COOKIE } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  const secure = isSecureRequest(req);
  res.cookies.set(USER_COOKIE, "", userCookieOptions(0, secure));
  for (const c of req.cookies.getAll()) {
    if (c.name.startsWith("grant_")) {
      res.cookies.set(c.name, "", {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }
  }
  return res;
}
