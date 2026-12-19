import { NextRequest, NextResponse } from "next/server";
import {
  isEmailUnsubscribed,
  resubscribeEmail,
  unsubscribeEmail,
  verifyUnsubscribeToken,
} from "@/lib/mailer";

export const dynamic = "force-dynamic";

/** 查询某个邮箱的退订状态（校验 HMAC 签名防伪造） */
export async function GET(req: NextRequest) {
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
  const token = (req.nextUrl.searchParams.get("token") || "").trim();
  if (!email || !token || !verifyUnsubscribeToken(email, token)) {
    return NextResponse.json({ error: "退订链接无效或已失效" }, { status: 400 });
  }
  return NextResponse.json({
    email,
    unsubscribed: isEmailUnsubscribed(email),
  });
}

/** 执行退订或恢复订阅（校验 HMAC 签名） */
export async function POST(req: NextRequest) {
  let body: { email?: string; token?: string; action?: string; reason?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const token = String(body.token ?? "").trim();
  if (!email || !token || !verifyUnsubscribeToken(email, token)) {
    return NextResponse.json({ error: "退订链接无效或已失效" }, { status: 400 });
  }

  if (body.action === "resubscribe") {
    resubscribeEmail(email);
    return NextResponse.json({
      ok: true,
      unsubscribed: false,
      message: "已重新订阅活动与更新通知邮件",
    });
  }

  unsubscribeEmail(email, String(body.reason ?? "user_clicked"));
  return NextResponse.json({
    ok: true,
    unsubscribed: true,
    message: "已成功退订营销与更新通知（系统交付、找回密码等重要事务邮件不受影响）",
  });
}
