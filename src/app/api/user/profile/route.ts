import { NextRequest, NextResponse } from "next/server";
import { getUserSession, userUnauthorized } from "@/lib/user-auth";
import { updateUserNickname } from "@/lib/users";

export async function PATCH(req: NextRequest) {
  const user = await getUserSession();
  if (!user) return userUnauthorized();

  let body: { nickname?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const res = updateUserNickname(user.id, body.nickname);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true, nickname: res.nickname });
}
