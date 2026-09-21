import { NextRequest, NextResponse } from "next/server";
import { USER_COOKIE } from "@/lib/session";
import { userCookieOptions } from "@/lib/user-auth";
import { isSecureRequest } from "@/lib/cookie-secure";

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(USER_COOKIE, "", userCookieOptions(0, isSecureRequest(req)));
  return res;
}
