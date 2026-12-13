import nodemailer from "nodemailer";
import { getDb } from "./db";

export type MailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  auth?: { user: string; pass: string };
  // 忽略 TLS 证书校验（自建 / 内网证书不通配时才用）
  tls?: { rejectUnauthorized: boolean };
  ignoreSsl: boolean;
};

// 读取原始库值（不走 SETTING_DEFAULTS 回退）
// 必须用原始值：否则 smtp_port 这类带默认值的字段永远返回 "465"，
// 会把「用户明确留空」与「从未设置」两种状态混淆。
function rawDbValue(key: string): string {
  try {
    const row = getDb()
      .prepare("SELECT value FROM site_settings WHERE key = ?")
      .get(key) as { value: string | null } | undefined;
    return (row?.value ?? "").trim();
  } catch {
    return "";
  }
}

function cfgBool(key: string, fallback: boolean): boolean {
  const raw = rawDbValue(key).toLowerCase();
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

function smtpConfig(): SmtpConfig | null {
  const host = rawDbValue("smtp_host");
  if (!host) return null;

  const port = Number(rawDbValue("smtp_port") || 465);
  const user = rawDbValue("smtp_user");
  const pass = rawDbValue("smtp_pass");
  // 「忽略 TLS 证书校验」需部署环境显式授权，后台开关单独无法开启：
  // 否则超管在 UI 上一键就能把邮件传输加密变成摆设（可被中间人读走
  // 兑换码与下载链接），而 UI 只有一行弱提示。
  const ignoreSsl =
    process.env.ALLOW_INSECURE_SMTP === "true" &&
    cfgBool("smtp_ignore_ssl", false);

  return {
    host,
    port,
    secure: cfgBool("smtp_secure", port === 465),
    auth: user ? { user, pass } : undefined,
    // 仅在开启时注入 tls 选项，避免影响默认行为
    ...(ignoreSsl ? { tls: { rejectUnauthorized: false } } : {}),
    ignoreSsl,
  };
}

export function isMailConfigured(): boolean {
  return smtpConfig() !== null;
}

// 供后台 / 诊断使用：不含密码的配置快照
export function describeMailConfig(): {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  ignoreSsl: boolean;
  from: string;
} {
  const cfg = smtpConfig();
  return {
    configured: cfg !== null,
    host: cfg?.host ?? "",
    port: cfg?.port ?? 0,
    secure: cfg?.secure ?? false,
    ignoreSsl: cfg?.ignoreSsl ?? false,
    from: rawDbValue("smtp_from") || cfg?.auth?.user || "",
  };
}

/**
 * 所有邮件都会先落到 email_outbox 表（便于排查 / 邮件服务未配置时人工补发），
 * 再尝试通过 SMTP 发送。
 * 返回 "sent" | "failed" | "skipped"。
 */
export async function sendMail(
  input: MailInput
): Promise<"sent" | "failed" | "skipped"> {
  const db = getDb();
  const info = db
    .prepare(
      "INSERT INTO email_outbox (recipient, subject, body) VALUES (?, ?, ?)"
    )
    .run(input.to, input.subject, input.text);
  const id = Number(info.lastInsertRowid);

  const cfg = smtpConfig();
  if (!cfg) {
    db.prepare("UPDATE email_outbox SET status = 'skipped', error = ? WHERE id = ?").run(
      "未配置 SMTP，请在后台「站点设置 → 邮件发送（SMTP）」中填写并保存",
      id
    );
    return "skipped";
  }

  try {
    // nodemailer 不认识自定义的 ignoreSsl 字段，发送前剥离
    const transportOptions: Omit<SmtpConfig, "ignoreSsl"> = {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
      ...(cfg.tls ? { tls: cfg.tls } : {}),
    };
    const transporter = nodemailer.createTransport(transportOptions);
    await transporter.sendMail({
      from: rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost",
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
    db.prepare(
      "UPDATE email_outbox SET status = 'sent', sent_at = datetime('now','localtime') WHERE id = ?"
    ).run(id);
    return "sent";
  } catch (err) {
    db.prepare("UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?").run(
      String(err instanceof Error ? err.message : err).slice(0, 500),
      id
    );
    return "failed";
  }
}

/** 重新发送发件箱中的已有邮件（原地更新状态与错误信息） */
export async function resendOutboxEmail(
  id: number
): Promise<
  | { ok: true; status: "sent" }
  | { ok: false; status: "not_found" | "skipped" | "failed"; error: string }
> {
  const db = getDb();
  const row = db
    .prepare("SELECT id, recipient, subject, body FROM email_outbox WHERE id = ?")
    .get(id) as
    | { id: number; recipient: string; subject: string; body: string }
    | undefined;
  if (!row) {
    return { ok: false, status: "not_found", error: "邮件记录不存在" };
  }

  const cfg = smtpConfig();
  if (!cfg) {
    const errMsg = "未配置 SMTP，请在后台「站点设置 → 邮件发送（SMTP）」中填写并保存";
    db.prepare("UPDATE email_outbox SET status = 'skipped', error = ? WHERE id = ?").run(
      errMsg,
      id
    );
    return { ok: false, status: "skipped", error: errMsg };
  }

  try {
    const transportOptions: Omit<SmtpConfig, "ignoreSsl"> = {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
      ...(cfg.tls ? { tls: cfg.tls } : {}),
    };
    const transporter = nodemailer.createTransport(transportOptions);
    await transporter.sendMail({
      from: rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost",
      to: row.recipient,
      subject: row.subject,
      text: row.body,
    });
    db.prepare(
      "UPDATE email_outbox SET status = 'sent', error = NULL, sent_at = datetime('now','localtime') WHERE id = ?"
    ).run(id);
    return { ok: true, status: "sent" };
  } catch (err) {
    const errMsg = String(err instanceof Error ? err.message : err).slice(0, 500);
    db.prepare("UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?").run(
      errMsg,
      id
    );
    return { ok: false, status: "failed", error: errMsg };
  }
}