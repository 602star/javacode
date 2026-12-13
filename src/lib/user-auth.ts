import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { USER_COOKIE, verifyUserToken } from "./session";
import { getUserById, type UserRow } from "./users";

// 读取当前登录用户（未登录 / 已注销 / 已禁用均返回 null）
export async function getUserSession(): Promise<UserRow | null> {
  const token = (await cookies()).get(USER_COOKIE)?.value;
  const payload = verifyUserToken(token);
  if (!payload) return null;

  const user = getUserById(payload.uid);
  if (!user || user.status !== "active") return null;
  if ((payload.ver ?? 0) !== (user.token_version ?? 0)) return null;
  return user;
}

export function userUnauthorized() {
  return NextResponse.json(
    { error: "请先登录后操作", needLogin: true },
    { status: 401 }
  );
}

// 会话 cookie 的统一选项（登录 / 注册共用）
// secure 由调用方按请求真实协议传入，避免 HTTP 部署下浏览器丢弃 cookie。
export function userCookieOptions(maxAgeSec: number, secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSec,
  };
}
