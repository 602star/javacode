import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { getDb } from "./db";
import { type EmailTheme, normalizeEmailTheme } from "./email-templates";

export type MailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  kind?: "system" | "broadcast" | "test";
  campaignId?: number | null;
  includeUnsubscribe?: boolean;
  theme?: EmailTheme;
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
  const ignoreSsl =
    process.env.ALLOW_INSECURE_SMTP === "true" &&
    cfgBool("smtp_ignore_ssl", false);

  return {
    host,
    port,
    secure: cfgBool("smtp_secure", port === 465),
    auth: user ? { user, pass } : undefined,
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

// —— 退订签名与状态管理 ——
function getUnsubscribeSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    rawDbValue("issue_api_secret") ||
    "codenice-unsubscribe-fallback-secret"
  );
}

export function createUnsubscribeToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  return crypto
    .createHmac("sha256", getUnsubscribeSecret())
    .update(`unsub:${normalized}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyUnsubscribeToken(email: string, token: string): boolean {
  const expected = createUnsubscribeToken(email);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from((token || "").trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildUnsubscribeUrl(email: string): string | undefined {
  const siteUrl = rawDbValue("site_url").replace(/\/+$/, "");
  if (!siteUrl) return undefined;
  const normalized = email.trim().toLowerCase();
  const token = createUnsubscribeToken(normalized);
  return `${siteUrl}/unsubscribe?email=${encodeURIComponent(normalized)}&token=${token}`;
}

export function isEmailUnsubscribed(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const db = getDb();
  const inList = db
    .prepare("SELECT 1 FROM email_unsubscribes WHERE email = ?")
    .get(normalized);
  if (inList) return true;
  const userOptOut = db
    .prepare("SELECT marketing_opt_out FROM users WHERE LOWER(TRIM(email)) = ?")
    .get(normalized) as { marketing_opt_out?: number } | undefined;
  return Boolean(userOptOut?.marketing_opt_out);
}

export function unsubscribeEmail(email: string, reason = "user_clicked"): void {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return;
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO email_unsubscribes (email, reason) VALUES (?, ?)
       ON CONFLICT(email) DO UPDATE SET reason = excluded.reason, created_at = datetime('now','localtime')`
    ).run(normalized, reason.slice(0, 200));
    db.prepare(
      "UPDATE users SET marketing_opt_out = 1 WHERE LOWER(TRIM(email)) = ?"
    ).run(normalized);
  });
  tx();
}

export function resubscribeEmail(email: string): void {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return;
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM email_unsubscribes WHERE email = ?").run(normalized);
    db.prepare(
      "UPDATE users SET marketing_opt_out = 0 WHERE LOWER(TRIM(email)) = ?"
    ).run(normalized);
  });
  tx();
}

/** 统一变量替换（支持 siteName / projectTitle / nickname / email / siteUrl / date） */
export function renderTemplateVars(
  tpl: string,
  vars: {
    siteName?: string;
    projectTitle?: string;
    email?: string;
    nickname?: string;
    siteUrl?: string;
  }
): string {
  const siteName = vars.siteName || rawDbValue("site_name") || "源仓";
  const siteUrl = (vars.siteUrl ?? rawDbValue("site_url")).replace(/\/+$/, "") || "https://example.com";
  const email = vars.email || "user@example.com";
  const nickname = vars.nickname || email.split("@")[0] || "同学";
  const projectTitle = vars.projectTitle || "精选项目";
  const today = new Date().toISOString().slice(0, 10);

  return tpl
    .replaceAll("{{siteName}}", siteName)
    .replaceAll("{{projectTitle}}", projectTitle)
    .replaceAll("{{email}}", email)
    .replaceAll("{{nickname}}", nickname)
    .replaceAll("{{siteUrl}}", siteUrl)
    .replaceAll("{{date}}", today);
}

type ThemePalette = {
  outerBg: string;
  cardBg: string;
  cardBorder: string;
  headerBg: string;
  headerText: string;
  headerSub: string;
  headerBorderBottom?: string;
  bodyText: string;
  strongText: string;
  accent: string;
  ctaBg: string;
  codeBg: string;
  codeText: string;
  footerBg: string;
  footerBorder: string;
  footerText: string;
  badge?: string;
};

const THEME_PALETTES: Record<EmailTheme, ThemePalette> = {
  brand: {
    outerBg: "#faf7f4",
    cardBg: "#ffffff",
    cardBorder: "#ede5dd",
    headerBg: "linear-gradient(135deg,#e05c2a,#c84718)",
    headerText: "#ffffff",
    headerSub: "rgba(255,255,255,0.88)",
    bodyText: "#3c332e",
    strongText: "#231d19",
    accent: "#e05c2a",
    ctaBg: "linear-gradient(135deg,#e05c2a,#c84718)",
    codeBg: "#fff4ee",
    codeText: "#c94919",
    footerBg: "#faf7f4",
    footerBorder: "#ede5dd",
    footerText: "#8c827a",
  },
  minimal: {
    outerBg: "#f3f4f6",
    cardBg: "#ffffff",
    cardBorder: "#e5e7eb",
    headerBg: "#ffffff",
    headerText: "#111827",
    headerSub: "#6b7280",
    headerBorderBottom: "3px solid #1f2937",
    bodyText: "#374151",
    strongText: "#111827",
    accent: "#1f2937",
    ctaBg: "#111827",
    codeBg: "#f3f4f6",
    codeText: "#111827",
    footerBg: "#f9fafb",
    footerBorder: "#e5e7eb",
    footerText: "#6b7280",
  },
  dark: {
    outerBg: "#0b1120",
    cardBg: "#111827",
    cardBorder: "#1f2937",
    headerBg: "linear-gradient(135deg,#1e1b4b,#312e81)",
    headerText: "#f8fafc",
    headerSub: "#a5b4fc",
    bodyText: "#cbd5e1",
    strongText: "#f8fafc",
    accent: "#38bdf8",
    ctaBg: "linear-gradient(135deg,#4f46e5,#2563eb)",
    codeBg: "#1e293b",
    codeText: "#38bdf8",
    footerBg: "#0f172a",
    footerBorder: "#1e293b",
    footerText: "#64748b",
  },
  promo: {
    outerBg: "#fff5f5",
    cardBg: "#ffffff",
    cardBorder: "#fecaca",
    headerBg: "linear-gradient(135deg,#dc2626,#ea580c)",
    headerText: "#ffffff",
    headerSub: "#fef08a",
    bodyText: "#3f2e2e",
    strongText: "#7f1d1d",
    accent: "#dc2626",
    ctaBg: "linear-gradient(135deg,#dc2626,#f59e0b)",
    codeBg: "#fef2f2",
    codeText: "#b91c1c",
    footerBg: "#fff5f5",
    footerBorder: "#fecaca",
    footerText: "#9a6b6b",
    badge: "限时特惠",
  },
  alert: {
    outerBg: "#fef2f2",
    cardBg: "#ffffff",
    cardBorder: "#fca5a5",
    headerBg: "linear-gradient(135deg,#991b1b,#dc2626)",
    headerText: "#ffffff",
    headerSub: "#fecaca",
    bodyText: "#374151",
    strongText: "#991b1b",
    accent: "#dc2626",
    ctaBg: "#b91c1c",
    codeBg: "#fee2e2",
    codeText: "#991b1b",
    footerBg: "#fef2f2",
    footerBorder: "#fecaca",
    footerText: "#7f1d1d",
    badge: "系统告警",
  },
};

/** 将行内轻量 Markdown 转为安全 HTML（加粗、链接、裸 URL、高亮提取码/兑换码） */
function formatInlineMarkdown(rawLine: string, p: ThemePalette): string {
  const escaped = escapeHtml(rawLine);

  const linkTokens: string[] = [];
  let out = escaped.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    (_m, label: string, url: string) => {
      const idx = linkTokens.length;
      linkTokens.push(
        `<a href="${url}" style="color:${p.accent};font-weight:600;text-decoration:underline">${label}</a>`
      );
      return `__MDLINK_${idx}__`;
    }
  );

  out = out.replace(
    /(https?:\/\/[^\s<]+)/g,
    `<a href="$1" style="color:${p.accent};word-break:break-all;text-decoration:underline">$1</a>`
  );

  out = out.replace(
    /\*\*([^*]+)\*\*/g,
    `<strong style="color:${p.strongText};font-weight:700">$1</strong>`
  );

  out = out.replace(
    /(提取码[：:]\s*|兑换码[：:]\s*)([A-Za-z0-9-]{3,32})/g,
    `$1<code style="background:${p.codeBg};color:${p.codeText};padding:2px 6px;border-radius:4px;font-weight:700;font-family:monospace">$2</code>`
  );

  out = out.replace(/__MDLINK_(\d+)__/g, (_m, i: string) => linkTokens[Number(i)] ?? "");
  return out;
}

/**
 * 将纯文本 / 轻量 Markdown 邮件渲染为带品牌顶栏、行动按钮与可选退订底栏的响应式 HTML 邮件。
 * 支持 5 套内置皮肤：brand / minimal / dark / promo / alert。
 */
export function renderEmailHtml(
  subject: string,
  text: string,
  options?: { unsubscribeUrl?: string; siteName?: string; theme?: EmailTheme }
): string {
  const siteName = options?.siteName || rawDbValue("site_name") || "源仓";
  const theme = normalizeEmailTheme(options?.theme, "brand");
  const p = THEME_PALETTES[theme];

  const lines = text.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '<div style="height:10px"></div>';

    const ctaMatch = trimmed.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (ctaMatch) {
      const label = escapeHtml(ctaMatch[1]);
      const url = escapeHtml(ctaMatch[2]);
      return `<div style="margin:16px 0"><a href="${url}" style="display:inline-block;background:${p.ctaBg};color:#ffffff;padding:10px 22px;border-radius:8px;font-size:14px;font-weight:600;text-decoration:none">${label}</a></div>`;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      return `<div style="margin:0 0 6px;padding-left:14px;line-height:1.7;color:${p.bodyText};font-size:14px"><span style="color:${p.accent};margin-right:6px">•</span>${formatInlineMarkdown(bulletMatch[1], p)}</div>`;
    }

    return `<p style="margin:0 0 8px;line-height:1.7;color:${p.bodyText};font-size:14px">${formatInlineMarkdown(line, p)}</p>`;
  });

  const badgeHtml = p.badge
    ? `<span style="display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.2);font-size:11px;font-weight:600;vertical-align:middle">${p.badge}</span>`
    : "";

  const unsubHtml = options?.unsubscribeUrl
    ? `<div style="margin-top:6px">不想再收到活动或更新通知？<a href="${escapeHtml(options.unsubscribeUrl)}" style="color:${p.footerText};text-decoration:underline">一键退订</a></div>`
    : "";

  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:${p.outerBg};font-family:system-ui,-apple-system,'Segoe UI','PingFang SC',sans-serif">
  <div style="max-width:580px;margin:0 auto;background:${p.cardBg};border-radius:16px;overflow:hidden;border:1px solid ${p.cardBorder}">
    <div style="background:${p.headerBg};padding:20px 24px;color:${p.headerText};${p.headerBorderBottom ? `border-bottom:${p.headerBorderBottom};` : ""}">
      <div style="font-size:12px;color:${p.headerSub}">${escapeHtml(siteName)}${badgeHtml}</div>
      <div style="margin-top:4px;font-size:18px;font-weight:700;color:${p.headerText}">${escapeHtml(subject)}</div>
    </div>
    <div style="padding:24px">${lines.join("")}</div>
    <div style="padding:14px 24px;background:${p.footerBg};border-top:1px solid ${p.footerBorder};font-size:12px;color:${p.footerText}">
      <div>本邮件由 ${escapeHtml(siteName)} 系统自动发出，请勿直接回复。</div>
      ${unsubHtml}
    </div>
  </div>
</body>
</html>`;
}

function buildTransportOptions(cfg: SmtpConfig, pooled = false) {
  return {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.auth,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    ...(cfg.tls ? { tls: cfg.tls } : {}),
    ...(pooled ? { pool: true, maxConnections: 1, maxMessages: 100 } : {}),
  };
}

/**
 * 所有即时邮件都会先落到 email_outbox 表，再尝试通过 SMTP 发送。
 * 返回 "sent" | "failed" | "skipped"。
 */
export async function sendMail(
  input: MailInput
): Promise<"sent" | "failed" | "skipped"> {
  const db = getDb();
  const kind = input.kind ?? "system";
  const includeUnsub = input.includeUnsubscribe ? 1 : 0;
  const theme = normalizeEmailTheme(input.theme, "brand");
  const info = db
    .prepare(
      "INSERT INTO email_outbox (recipient, subject, body, kind, campaign_id, include_unsubscribe, theme) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
    .run(
      input.to,
      input.subject,
      input.text,
      kind,
      input.campaignId ?? null,
      includeUnsub,
      theme
    );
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
    const transporter = nodemailer.createTransport(buildTransportOptions(cfg, false));
    const unsubUrl = includeUnsub ? buildUnsubscribeUrl(input.to) : undefined;
    await transporter.sendMail({
      from: rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost",
      to: input.to,
      subject: input.subject,
      text: input.text,
      html:
        input.html ??
        renderEmailHtml(input.subject, input.text, {
          unsubscribeUrl: unsubUrl,
          theme,
        }),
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

/** 重新统计某个群发批次的发送进度与终态 */
export function refreshCampaignStats(campaignId: number): void {
  const db = getDb();
  const agg = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN status IN ('failed', 'skipped') THEN 1 ELSE 0 END) AS failed,
         SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending
       FROM email_outbox
       WHERE campaign_id = ?`
    )
    .get(campaignId) as {
    total: number;
    sent: number | null;
    failed: number | null;
    cancelled: number | null;
    pending: number | null;
  };

  const sent = agg.sent ?? 0;
  const failed = agg.failed ?? 0;
  const cancelled = agg.cancelled ?? 0;
  const pending = agg.pending ?? 0;

  const current = db
    .prepare("SELECT status, scheduled_at FROM email_campaigns WHERE id = ?")
    .get(campaignId) as { status: string; scheduled_at: string | null } | undefined;
  if (!current) return;

  let nextStatus = current.status;
  if (pending === 0) {
    nextStatus = cancelled > 0 && sent === 0 && failed === 0 ? "cancelled" : "completed";
  } else if (current.status === "cancelled") {
    nextStatus = "cancelled";
  } else if (sent > 0 || failed > 0) {
    nextStatus = "sending";
  } else if (current.scheduled_at && Date.parse(current.scheduled_at) > Date.now()) {
    nextStatus = "scheduled";
  } else {
    nextStatus = "queued";
  }

  db.prepare(
    `UPDATE email_campaigns
        SET total_count = ?,
            sent_count = ?,
            failed_count = ?,
            cancelled_count = ?,
            status = ?,
            started_at = CASE WHEN started_at IS NULL AND (? > 0 OR ? > 0) THEN datetime('now','localtime') ELSE started_at END,
            completed_at = CASE WHEN ? = 'completed' OR ? = 'cancelled' THEN COALESCE(completed_at, datetime('now','localtime')) ELSE NULL END
      WHERE id = ?`
  ).run(
    agg.total,
    sent,
    failed,
    cancelled,
    nextStatus,
    sent,
    failed,
    nextStatus,
    nextStatus,
    campaignId
  );
}

/** 原子化创建群发批次并将全部待发邮件落库（防重启丢队列，支持定时发送与节流） */
export function enqueueBroadcastCampaign(params: {
  subject: string;
  audienceType: string;
  audienceLabel: string;
  audienceFilterJson: string;
  scheduledAt: string | null;
  throttleMs: number;
  includeUnsubscribe: boolean;
  theme?: EmailTheme;
  createdBy: string;
  messages: Array<{ recipient: string; subject: string; body: string }>;
}): { campaignId: number; queued: number } {
  const db = getDb();
  const isScheduled = Boolean(
    params.scheduledAt && Date.parse(params.scheduledAt) > Date.now() + 15_000
  );
  const initialStatus = isScheduled ? "scheduled" : "queued";
  const throttle = Math.min(Math.max(Math.round(params.throttleMs || 400), 100), 3000);
  const includeUnsub = params.includeUnsubscribe ? 1 : 0;
  const theme = normalizeEmailTheme(params.theme, "brand");

  let campaignId = 0;
  const tx = db.transaction(() => {
    const res = db
      .prepare(
        `INSERT INTO email_campaigns (
          subject, audience_type, audience_label, audience_filter_json,
          total_count, status, scheduled_at, throttle_ms, include_unsubscribe, theme, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.subject,
        params.audienceType,
        params.audienceLabel,
        params.audienceFilterJson,
        params.messages.length,
        initialStatus,
        params.scheduledAt,
        throttle,
        includeUnsub,
        theme,
        params.createdBy
      );
    campaignId = Number(res.lastInsertRowid);

    const ins = db.prepare(
      `INSERT INTO email_outbox (
        recipient, subject, body, status, kind, campaign_id, scheduled_at, include_unsubscribe, theme
      ) VALUES (?, ?, ?, 'pending', 'broadcast', ?, ?, ?, ?)`
    );
    for (const m of params.messages) {
      ins.run(m.recipient, m.subject, m.body, campaignId, params.scheduledAt, includeUnsub, theme);
    }
  });
  tx();

  return { campaignId, queued: params.messages.length };
}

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
      "SELECT id, recipient, subject, body, status, retry_count, campaign_id, include_unsubscribe, theme FROM email_outbox WHERE id = ?"
    )
    .get(id) as
    | {
        id: number;
        recipient: string;
        subject: string;
        body: string;
        status: string;
        retry_count: number;
        campaign_id: number | null;
        include_unsubscribe: number;
        theme?: string;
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
    if (row.campaign_id) refreshCampaignStats(row.campaign_id);
    return { ok: false, status: "skipped", error: errMsg };
  }

  inFlightOutboxIds.add(id);
  db.prepare(
    "UPDATE email_outbox SET next_retry_at = datetime('now','localtime','+5 minutes') WHERE id = ? AND status != 'sent'"
  ).run(id);

  try {
    const transporter = nodemailer.createTransport(buildTransportOptions(cfg, false));
    const unsubUrl = row.include_unsubscribe ? buildUnsubscribeUrl(row.recipient) : undefined;
    await transporter.sendMail({
      from: rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost",
      to: row.recipient,
      subject: row.subject,
      text: row.body,
      html: renderEmailHtml(row.subject, row.body, {
        unsubscribeUrl: unsubUrl,
        theme: normalizeEmailTheme(row.theme, "brand"),
      }),
    });
    db.prepare(
      "UPDATE email_outbox SET status = 'sent', error = NULL, next_retry_at = NULL, sent_at = datetime('now','localtime') WHERE id = ?"
    ).run(id);
    if (row.campaign_id) refreshCampaignStats(row.campaign_id);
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
    if (row.campaign_id) refreshCampaignStats(row.campaign_id);
    return { ok: false, status: "failed", error: errMsg };
  } finally {
    inFlightOutboxIds.delete(id);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const workerState = globalThis as unknown as {
  __broadcastWorkerRunning?: boolean;
};

/**
 * 处理到期的待发群发邮件（持久化队列 + 连接池 + 速率节流，进程重启后自动续发）。
 */
export async function processPendingBroadcastEmails(maxBatch = 40): Promise<string> {
  if (workerState.__broadcastWorkerRunning) return "群发队列正在投递中，跳过重叠调度";

  const db = getDb();
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT o.id, o.recipient, o.subject, o.body, o.campaign_id, o.include_unsubscribe, o.theme,
              COALESCE(c.throttle_ms, 400) AS throttle_ms
         FROM email_outbox o
         LEFT JOIN email_campaigns c ON c.id = o.campaign_id
        WHERE o.status = 'pending'
          AND (o.scheduled_at IS NULL OR o.scheduled_at <= ?)
          AND (c.id IS NULL OR c.status != 'cancelled')
        ORDER BY o.id ASC
        LIMIT ?`
    )
    .all(nowIso, Math.max(1, Math.min(maxBatch, 100))) as Array<{
    id: number;
    recipient: string;
    subject: string;
    body: string;
    campaign_id: number | null;
    include_unsubscribe: number;
    theme?: string;
    throttle_ms: number;
  }>;

  if (rows.length === 0) return "无待投递群发邮件";

  const cfg = smtpConfig();
  const touchedCampaigns = new Set<number>();

  if (!cfg) {
    const errMsg = "未配置 SMTP，请在后台「站点设置 → 邮件发送（SMTP）」中填写并保存";
    const tx = db.transaction(() => {
      const upd = db.prepare(
        "UPDATE email_outbox SET status = 'skipped', error = ? WHERE id = ? AND status = 'pending'"
      );
      for (const r of rows) {
        upd.run(errMsg, r.id);
        if (r.campaign_id) touchedCampaigns.add(r.campaign_id);
      }
    });
    tx();
    for (const cid of touchedCampaigns) refreshCampaignStats(cid);
    return `SMTP 未配置，标记 ${rows.length} 封待发邮件为跳过`;
  }

  workerState.__broadcastWorkerRunning = true;
  const transporter = nodemailer.createTransport(buildTransportOptions(cfg, true));
  const fromAddr = rawDbValue("smtp_from") || rawDbValue("smtp_user") || "no-reply@localhost";

  let sent = 0;
  let failed = 0;
  try {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (inFlightOutboxIds.has(r.id)) continue;

      // 每封发前复查是否被管理员中途取消
      const cur = db
        .prepare("SELECT status FROM email_outbox WHERE id = ?")
        .get(r.id) as { status: string } | undefined;
      if (!cur || cur.status !== "pending") continue;

      inFlightOutboxIds.add(r.id);
      try {
        const unsubUrl = r.include_unsubscribe ? buildUnsubscribeUrl(r.recipient) : undefined;
        await transporter.sendMail({
          from: fromAddr,
          to: r.recipient,
          subject: r.subject,
          text: r.body,
          html: renderEmailHtml(r.subject, r.body, {
            unsubscribeUrl: unsubUrl,
            theme: normalizeEmailTheme(r.theme, "brand"),
          }),
        });
        db.prepare(
          "UPDATE email_outbox SET status = 'sent', error = NULL, next_retry_at = NULL, sent_at = datetime('now','localtime') WHERE id = ?"
        ).run(r.id);
        sent += 1;
      } catch (err) {
        const errMsg = String(err instanceof Error ? err.message : err).slice(0, 500);
        db.prepare(
          `UPDATE email_outbox
              SET status = 'failed',
                  error = ?,
                  retry_count = retry_count + 1,
                  next_retry_at = datetime('now','localtime','+2 minutes')
            WHERE id = ?`
        ).run(errMsg, r.id);
        failed += 1;
      } finally {
        inFlightOutboxIds.delete(r.id);
      }

      if (r.campaign_id) {
        touchedCampaigns.add(r.campaign_id);
        refreshCampaignStats(r.campaign_id);
      }

      // 节流防 SMTP 频控封号
      if (i < rows.length - 1) {
        const delay = Math.min(Math.max(r.throttle_ms || 400, 100), 3000);
        await sleep(delay);
      }
    }
  } finally {
    try {
      transporter.close();
    } catch {
      // ignore
    }
    for (const cid of touchedCampaigns) refreshCampaignStats(cid);
    workerState.__broadcastWorkerRunning = false;
  }

  return `群发投递 ${rows.length} 封：成功 ${sent}，失败 ${failed}`;
}

/** 立即触发后台异步清空全部到期群发队列（非阻塞） */
export function kickBroadcastWorker(): void {
  if (workerState.__broadcastWorkerRunning) return;
  void (async () => {
    // 最多连续跑 20 批（每批 40 封，可覆盖 800 封），剩余由每分钟定时任务接力
    for (let round = 0; round < 20; round++) {
      const msg = await processPendingBroadcastEmails(40).catch(() => "无待投递群发邮件");
      if (msg.startsWith("无待投递") || msg.startsWith("SMTP 未配置") || msg.startsWith("群发队列正在")) {
        break;
      }
    }
  })();
}

/** 后台定时补偿重试到期的失败邮件 + 推进到期群发/定时群发队列 */
export async function retryDueOutboxEmails(limit = 10): Promise<string> {
  const broadcastMsg = await processPendingBroadcastEmails(40);
  if (!isMailConfigured()) return `SMTP 未配置，跳过补偿重试（${broadcastMsg}）`;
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

  if (rows.length === 0) return `无待重试失败邮件；${broadcastMsg}`;
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const res = await resendOutboxEmail(r.id);
    if (res.ok) sent += 1;
    else failed += 1;
  }
  return `补偿重试 ${rows.length} 封（成功 ${sent}，失败 ${failed}）；${broadcastMsg}`;
}

/** 批量重发发件箱中的失败/未发邮件（单次最多 30 封） */
export async function resendFailedOutboxEmails(
  limit = 30
): Promise<{ total: number; sent: number; failed: number }> {
  const rows = getDb()
    .prepare(
      `SELECT id FROM email_outbox
        WHERE status IN ('failed', 'skipped', 'pending')
          AND (scheduled_at IS NULL OR scheduled_at <= ?)
        ORDER BY id DESC
        LIMIT ?`
    )
    .all(new Date().toISOString(), Math.max(1, Math.min(limit, 50))) as Array<{ id: number }>;

  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const res = await resendOutboxEmail(r.id);
    if (res.ok) sent += 1;
    else failed += 1;
  }
  return { total: rows.length, sent, failed };
}
