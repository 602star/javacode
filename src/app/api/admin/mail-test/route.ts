import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { sendMail, describeMailConfig } from "@/lib/mailer";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

// 返回当前 SMTP 配置快照（不含密码）与是否已配置。
// SMTP 属站点设置范畴，仅超管可见 / 可测。
export async function GET() {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  return NextResponse.json({ config: describeMailConfig() });
}

// 发送一封测试邮件，用于验证后台填写的 SMTP 配置
export async function POST(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const to = String(body.to ?? "").trim();
  if (!to) return NextResponse.json({ error: "请填写收件邮箱" }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json({ error: "收件邮箱格式不正确" }, { status: 400 });
  }

  const cfg = describeMailConfig();
  if (!cfg.configured) {
    return NextResponse.json(
      { error: "尚未配置 SMTP 服务器，请先在下方填写并保存", result: "skipped" },
      { status: 400 }
    );
  }

  const result = await sendMail({
    to,
    subject: "【测试邮件】SMTP 配置验证",
    text: [
      "这是一封来自站点的测试邮件。",
      "",
      `SMTP 服务器：${cfg.host}:${cfg.port}`,
      `SSL/TLS：${cfg.secure ? "启用" : "关闭"}`,
      `忽略 SSL 证书校验：${cfg.ignoreSsl ? "已开启" : "关闭"}`,
      `发件人：${cfg.from || "(未设置)"}`,
      "",
      "收到本邮件说明 SMTP 配置可用。",
    ].join("\n"),
  });

  logAdmin(
    session,
    "mail.test",
    to,
    `发送测试邮件：${result}`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: result === "sent",
    result,
    config: describeMailConfig(),
  });
}