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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 将纯文本邮件自动渲染为带品牌顶栏与可点击链接的响应式 HTML 邮件 */
export function renderEmailHtml(subject: string, text: string): string {
  const siteName = rawDbValue("site_name") || "青戈技术小栈";
  const lines = text.split(/\r?\n/).map((line) => {
    const escaped = escapeHtml(line);
    // 将 http(s) 链接转为可点击的按钮/链接
    const linked = escaped.replace(
      /(https?:\/\/[^\s<]+)/g,
      '<a href="$1" style="color:#e05c2a;word-break:break-all;text-decoration:underline">$1</a>'
    );
    // 高亮提取码 / 兑换码
    const highlighted = linked.replace(
      /(提取码[：:]\s*|兑换码[：:]\s*)([A-Za-z0-9-]{3,32})/g,
      '$1<code style="background:#fff4ee;color:#c94919;padding:2px 6px;border-radius:4px;font-weight:700;font-family:monospace">$2</code>'
    );
    if (!line.trim()) return '<div style="height:10px"></div>';
    return `<p style="margin:0 0 8px;line-height:1.7;color:#3c332e;font-size:14px">${highlighted}</p>`;
  });

  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#faf7f4;font-family:system-ui,-apple-system,'Segoe UI','PingFang SC',sans-serif">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #ede5dd">
    <div style="background:linear-gradient(135deg,#e05c2a,#c84718);padding:20px 24px;color:#ffffff">
      <div style="font-size:12px;opacity:0.88">${escapeHtml(siteName)}</div>
      <div style="margin-top:4px;font-size:18px;font-weight:700">${escapeHtml(subject)}</div>
    </div>
    <div style="padding:24px">${lines.join("")}</div>
    <div style="padding:14px 24px;background:#faf7f4;border-top:1px solid #ede5dd;font-size:12px;color:#8c827a">
      本邮件由 ${escapeHtml(siteName)} 系统自动发出，请勿直接回复。
    </div>
  </div>
</body>
</html>`;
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
    // nodemailer 不认识自定义的 ignoreSsl 字段，发送前剥离，并补齐显式超时防阻塞
    const transportOptions = {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      ...(cfg.tls ? { tls: cfg.tls } : {}),
    };
    const transporter = nodemailer.createTransport(transportOptions);
    await transporter.sendMail({
      from: rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost",
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html ?? renderEmailHtml(input.subject, input.text),
    });
    db.prepare(
      "UPDATE email_outbox SET status = 'sent', error = NULL, next_retry_at = NULL, sent_at = datetime('now','localtime') WHERE id = ?"
    ).run(id);
    return "sent";
  } catch (err) {
    db.prepare(
      `UPDATE email_outbox
          SET status = 'failed',
              error = ?,
              next_retry_at = datetime('now','localtime','+2 minutes')
        WHERE id = ?`
    ).run(
      String(err instanceof Error ? err.message : err).slice(0, 500),
      id
    );
    return "failed";
  }
}

const MAX_AUTO_RETRY = 3;
const RETRY_DELAY_MINUTES = [2, 10, 30];
const inFlightOutboxIds = new Set<number>();

/** 重新发送发件箱中的已有邮件（原地更新状态与错误信息，防并发重复发信） */
export async function resendOutboxEmail(
  id: number
): Promise<
  | { ok: true; status: "sent" }
  | { ok: false; status: "not_found" | "skipped" | "failed"; error: string }
> {
  if (inFlightOutboxIds.has(id)) {
    return { ok: false, status: "skipped", error: "该邮件正在发送中，请勿重复提交" };
  }
  const db = getDb();
  const row = db
    .prepare(
      "SELECT id, recipient, subject, body, status, retry_count FROM email_outbox WHERE id = ?"
    )
    .get(id) as
    | {
        id: number;
        recipient: string;
        subject: string;
        body: string;
        status: string;
        retry_count: number;
      }
    | undefined;
  if (!row) {
    return { ok: false, status: "not_found", error: "邮件记录不存在" };
  }
  if (row.status === "sent") {
    return { ok: true, status: "sent" };
  }

  const cfg = smtpConfig();
  if (!cfg) {
    const errMsg = "未配置 SMTP，请在后台「站点设置 → 邮件发送（SMTP）」中填写并保存";
    db.prepare(
      "UPDATE email_outbox SET status = 'skipped', error = ?, next_retry_at = NULL WHERE id = ?"
    ).run(errMsg, id);
    return { ok: false, status: "skipped", error: errMsg };
  }

  inFlightOutboxIds.add(id);
  // 发信前先原子顺延 next_retry_at，防止定时器重叠或跨实例重复捞取同一封
  db.prepare(
    "UPDATE email_outbox SET next_retry_at = datetime('now','localtime','+5 minutes') WHERE id = ? AND status != 'sent'"
  ).run(id);

  try {
    const transportOptions = {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      ...(cfg.tls ? { tls: cfg.tls } : {}),
    };
    const transporter = nodemailer.createTransport(transportOptions);
    await transporter.sendMail({
      from: rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost",
      to: row.recipient,
      subject: row.subject,
      text: row.body,
      html: renderEmailHtml(row.subject, row.body),
    });
    db.prepare(
      "UPDATE email_outbox SET status = 'sent', error = NULL, next_retry_at = NULL, sent_at = datetime('now','localtime') WHERE id = ?"
    ).run(id);
    return { ok: true, status: "sent" };
  } catch (err) {
    const errMsg = String(err instanceof Error ? err.message : err).slice(0, 500);
    const nextRetryCount = (row.retry_count ?? 0) + 1;
    const delayMin = RETRY_DELAY_MINUTES[nextRetryCount];
    if (nextRetryCount < MAX_AUTO_RETRY && delayMin) {
      db.prepare(
        `UPDATE email_outbox
            SET status = 'failed',
                error = ?,
                retry_count = ?,
                next_retry_at = datetime('now','localtime', ?)
          WHERE id = ?`
      ).run(errMsg, nextRetryCount, `+${delayMin} minutes`, id);
    } else {
      db.prepare(
        `UPDATE email_outbox
            SET status = 'failed',
                error = ?,
                retry_count = ?,
                next_retry_at = NULL
          WHERE id = ?`
      ).run(errMsg, nextRetryCount, id);
    }
    return { ok: false, status: "failed", error: errMsg };
  } finally {
    inFlightOutboxIds.delete(id);
  }
}

/** 后台定时补偿重试到期的失败邮件（最多自动重试 3 次，指数退避：2m / 10m / 30m） */
export async function retryDueOutboxEmails(limit = 10): Promise<string> {
  if (!isMailConfigured()) return "SMTP 未配置，跳过补偿重试";
  const rows = getDb()
    .prepare(
      `SELECT id FROM email_outbox
        WHERE status = 'failed'
          AND retry_count < ?
          AND next_retry_at IS NOT NULL
          AND next_retry_at <= datetime('now','localtime')
        ORDER BY id ASC
        LIMIT ?`
    )
    .all(MAX_AUTO_RETRY, Math.max(1, Math.min(limit, 20))) as Array<{ id: number }>;

  if (rows.length === 0) return "无待重试失败邮件";
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const res = await resendOutboxEmail(r.id);
    if (res.ok) sent += 1;
    else failed += 1;
  }
  return `补偿重试 ${rows.length} 封：成功 ${sent}，失败 ${failed}`;
}

/** 批量重发发件箱中的失败/未发邮件（单次最多 30 封） */
export async function resendFailedOutboxEmails(
  limit = 30
): Promise<{ total: number; sent: number; failed: number }> {
  const rows = getDb()
    .prepare(
      `SELECT id FROM email_outbox
        WHERE status IN ('failed', 'skipped', 'pending')
        ORDER BY id DESC
        LIMIT ?`
    )
    .all(Math.max(1, Math.min(limit, 50))) as Array<{ id: number }>;

  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const res = await resendOutboxEmail(r.id);
    if (res.ok) sent += 1;
    else failed += 1;
  }
  return { total: rows.length, sent, failed };
}