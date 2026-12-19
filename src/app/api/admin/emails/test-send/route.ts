import { NextRequest, NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth";
import { isMailConfigured, renderTemplateVars, sendMail } from "@/lib/mailer";
import { normalizeEmailTheme } from "@/lib/email-templates";
import { sendBarkNotification } from "@/lib/observability/bark";
import { getSettings } from "@/lib/settings";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 测试发送：支持邮件（带皮肤）或 Bark 推送（用于告警模板） */
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  let body: {
    channel?: "email" | "bark";
    to?: string;
    subject?: string;
    body?: string;
    theme?: string;
    projectTitle?: string;
    nickname?: string;
    includeUnsubscribe?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const channel = body.channel === "bark" ? "bark" : "email";
  const subjectTpl = String(body.subject ?? "").trim().slice(0, 200);
  const bodyTpl = String(body.body ?? "").trim().slice(0, 10000);
  const theme = normalizeEmailTheme(body.theme, "brand");

  if (!subjectTpl || !bodyTpl) {
    return NextResponse.json({ error: "主题和正文不能为空" }, { status: 400 });
  }

  const settings = getSettings();
  const base = (settings.site_url || "https://example.com").replace(/\/+$/, "");
  const vars = {
    siteName: settings.site_name || "源仓",
    siteUrl: base,
    projectTitle: body.projectTitle || "测试项目",
    email: String(body.to ?? "").trim() || "admin@example.com",
    nickname: body.nickname || guard.session.username || "管理员",
  };

  const renderedSubject = `[测试] ${renderTemplateVars(subjectTpl, vars)}`;
  const renderedBody = renderTemplateVars(bodyTpl, vars);

  if (channel === "bark") {
    const res = await sendBarkNotification(
      {
        eventKind: "test",
        title: renderedSubject,
        body: renderedBody.slice(0, 300),
        group: "codenice-test",
      },
      { ignoreEnabledFlag: true, maxAttempts: 1 }
    );
    logAdmin(
      guard.session,
      "email.test_bark",
      "bark",
      `发送告警模板 Bark 测试推送（${res.ok ? "成功" : res.message}）`,
      getClientIp(req)
    );
    if (res.ok) {
      return NextResponse.json({ ok: true, message: "Bark 测试推送已发送，请检查手机通知" });
    }
    return NextResponse.json({ error: res.message || "Bark 推送失败" }, { status: 400 });
  }

  const to = String(body.to ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(to)) {
    return NextResponse.json({ error: "请输入有效的测试收件邮箱" }, { status: 400 });
  }
  if (!isMailConfigured()) {
    return NextResponse.json(
      { error: "未配置 SMTP，请先前往「站点设置 → 邮件发送（SMTP）」填写并保存" },
      { status: 400 }
    );
  }

  const status = await sendMail({
    to,
    subject: renderedSubject,
    text: renderedBody,
    kind: "test",
    theme,
    includeUnsubscribe: Boolean(body.includeUnsubscribe),
  });

  logAdmin(
    guard.session,
    "email.test_send",
    to,
    `发送模板测试邮件（${status}，皮肤：${theme}）：${renderedSubject}`,
    getClientIp(req)
  );

  if (status === "sent") {
    return NextResponse.json({ ok: true, status, message: `测试邮件已发送至 ${to}` });
  }
  return NextResponse.json(
    { error: status === "skipped" ? "未配置 SMTP" : "SMTP 发送失败，请到「发件箱」查看详细报错" },
    { status: 500 }
  );
}
