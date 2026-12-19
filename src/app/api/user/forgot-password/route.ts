import { NextRequest, NextResponse } from "next/server";
import {
  createPasswordResetToken,
  findUserByEmail,
  isValidEmail,
  normalizeEmail,
} from "@/lib/users";
import { sendMail } from "@/lib/mailer";
import { renderSystemTemplate } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { verifyCaptcha } from "@/lib/captcha";

// 防止邮箱轰炸与枚举：同 IP 每 15 分钟最多 5 次
const checkRate = createGuardedLimiter({
  perIpMax: 5,
  windowMs: 15 * 60 * 1000,
  globalMax: 100,
});

export async function POST(req: NextRequest) {
  const rl = checkRate(getClientIp(req));
  if (!rl.ok) {
    return NextResponse.json(
      { error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { email?: string; captchaToken?: string; captchaCode?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "请输入正确的邮箱地址" }, { status: 400 });
  }

  const settings = getSettings();
  if (!settings.smtp_host?.trim() || !settings.smtp_user?.trim()) {
    return NextResponse.json(
      {
        error:
          "当前站点尚未配置邮件发送服务，暂不支持自助发送重置邮件，请联系站点客服协助重置密码。",
      },
      { status: 503 }
    );
  }

  const cap = verifyCaptcha(body.captchaToken, body.captchaCode);
  if (!cap.ok) {
    return NextResponse.json({ error: cap.error }, { status: 400 });
  }

  // 无论邮箱是否存在都返回一致的成功提示，避免暴露已注册邮箱
  const genericMsg =
    "如果该邮箱已在本站注册，重置密码链接已发送至你的邮箱（30 分钟内有效），请注意查收垃圾箱。";

  const user = findUserByEmail(email);
  if (user && user.status === "active") {
    const { token } = createPasswordResetToken(user.id, 30);
    const base = getSiteUrl(req.nextUrl.origin);
    const resetUrl = `${base}/reset-password?token=${encodeURIComponent(token)}`;
    const tpl = renderSystemTemplate("sys_forgot_password", {
      siteName: settings.site_name || "源仓",
      resetUrl,
      expireMinutes: 30,
      email: user.email,
    });

    await sendMail({
      to: user.email,
      subject: tpl.subject,
      text: tpl.body,
      theme: tpl.theme,
      kind: "system",
    });
  }

  return NextResponse.json({ ok: true, message: genericMsg });
}
