import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import {
  enqueueBroadcastCampaign,
  kickBroadcastWorker,
  renderTemplateVars,
} from "@/lib/mailer";
import { normalizeEmailTheme } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MAX_BROADCAST = 500;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AudienceType =
  | "custom"
  | "project_buyers"
  | "all_buyers"
  | "non_buyers"
  | "all_users";

type Recipient = { email: string; nickname: string; userId?: number | null };

type AudienceFilter = {
  audience: AudienceType;
  projectIds: string[];
  userIds: number[];
  customEmails: string[];
  excludeEmails: string[];
  regFrom: string;
  regTo: string;
  buyFrom: string;
  buyTo: string;
  activityMode: "" | "active_within" | "inactive_over";
  activityDays: number;
  includeOptOut: boolean;
};

function parseEmailList(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw.map((x) => String(x ?? ""))
    : String(raw ?? "").split(/[\s,;，；\r\n]+/);
  const out = new Set<string>();
  for (const item of arr) {
    const e = item.trim().toLowerCase();
    if (e && EMAIL_RE.test(e)) out.add(e);
  }
  return Array.from(out);
}

function parseIdList(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw.map((x) => String(x ?? ""))
    : String(raw ?? "").split(",");
  return Array.from(new Set(arr.map((s) => s.trim()).filter(Boolean)));
}

function parseIntList(raw: unknown): number[] {
  return parseIdList(raw)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function normalizeDate(raw: unknown): string {
  const s = String(raw ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

function normalizeAudience(raw: unknown): AudienceType {
  const v = String(raw ?? "").trim();
  if (
    v === "custom" ||
    v === "project_buyers" ||
    v === "all_buyers" ||
    v === "non_buyers" ||
    v === "all_users"
  ) {
    return v;
  }
  return "project_buyers";
}

function getOptOutEmailSet(): Set<string> {
  const db = getDb();
  const set = new Set<string>();
  const rows1 = db
    .prepare("SELECT LOWER(TRIM(email)) AS email FROM email_unsubscribes")
    .all() as Array<{ email: string }>;
  for (const r of rows1) if (r.email) set.add(r.email);
  const rows2 = db
    .prepare("SELECT LOWER(TRIM(email)) AS email FROM users WHERE marketing_opt_out = 1")
    .all() as Array<{ email: string }>;
  for (const r of rows2) if (r.email) set.add(r.email);
  return set;
}

function resolveRecipients(filter: AudienceFilter): {
  recipients: Recipient[];
  projectTitle: string;
  excludedOptOutCount: number;
  capped: boolean;
} {
  const db = getDb();
  let projectTitle = "";
  let rawList: Recipient[] = [];

  if (filter.audience === "custom") {
    const map = new Map<string, Recipient>();
    if (filter.userIds.length > 0) {
      const ph = filter.userIds.map(() => "?").join(",");
      const rows = db
        .prepare(
          `SELECT id, LOWER(TRIM(email)) AS email, COALESCE(nickname, '') AS nickname
             FROM users
            WHERE id IN (${ph}) AND email LIKE '%@%'`
        )
        .all(...filter.userIds) as Array<{ id: number; email: string; nickname: string }>;
      for (const r of rows) {
        map.set(r.email, { email: r.email, nickname: r.nickname, userId: r.id });
      }
    }
    for (const email of filter.customEmails) {
      if (!map.has(email)) {
        const u = db
          .prepare("SELECT id, COALESCE(nickname, '') AS nickname FROM users WHERE LOWER(TRIM(email)) = ?")
          .get(email) as { id: number; nickname: string } | undefined;
        map.set(email, {
          email,
          nickname: u?.nickname ?? "",
          userId: u?.id ?? null,
        });
      }
    }
    rawList = Array.from(map.values());
  } else if (filter.audience === "project_buyers" || filter.audience === "all_buyers") {
    const conds: string[] = [
      "g.revoked = 0",
      "COALESCE(u.email, g.email) IS NOT NULL",
      "TRIM(COALESCE(u.email, g.email)) LIKE '%@%'",
    ];
    const args: Array<string | number> = [];

    if (filter.audience === "project_buyers") {
      if (filter.projectIds.length === 0) {
        return { recipients: [], projectTitle: "", excludedOptOutCount: 0, capped: false };
      }
      const ph = filter.projectIds.map(() => "?").join(",");
      conds.push(`g.project_id IN (${ph})`);
      args.push(...filter.projectIds);

      const projs = db
        .prepare(`SELECT title FROM projects WHERE id IN (${ph})`)
        .all(...filter.projectIds) as Array<{ title: string }>;
      projectTitle =
        projs.length === 1
          ? projs[0].title
          : projs.length > 1
            ? `${projs[0].title} 等 ${projs.length} 个项目`
            : filter.projectIds[0];
    }

    if (filter.buyFrom) {
      conds.push("g.created_at >= ?");
      args.push(`${filter.buyFrom} 00:00:00`);
    }
    if (filter.buyTo) {
      conds.push("g.created_at <= ?");
      args.push(`${filter.buyTo} 23:59:59`);
    }
    if (filter.regFrom) {
      conds.push("u.created_at >= ?");
      args.push(`${filter.regFrom} 00:00:00`);
    }
    if (filter.regTo) {
      conds.push("u.created_at <= ?");
      args.push(`${filter.regTo} 23:59:59`);
    }
    if (filter.activityMode === "active_within" && filter.activityDays > 0) {
      conds.push("u.last_login_at >= datetime('now','localtime', ?)");
      args.push(`-${filter.activityDays} days`);
    } else if (filter.activityMode === "inactive_over" && filter.activityDays > 0) {
      conds.push("(u.last_login_at IS NULL OR u.last_login_at < datetime('now','localtime', ?))");
      args.push(`-${filter.activityDays} days`);
    }

    rawList = db
      .prepare(
        `SELECT LOWER(TRIM(COALESCE(u.email, g.email))) AS email,
                MAX(COALESCE(u.nickname, '')) AS nickname,
                MAX(u.id) AS userId
           FROM access_grants g
           LEFT JOIN users u ON u.id = g.user_id
          WHERE ${conds.join(" AND ")}
          GROUP BY LOWER(TRIM(COALESCE(u.email, g.email)))
          ORDER BY MAX(g.created_at) DESC
          LIMIT ?`
      )
      .all(...args, MAX_BROADCAST + 100) as Recipient[];
  } else {
    // all_users 或 non_buyers（已注册但无有效凭证的潜客）
    const conds: string[] = ["u.status = 'active'", "u.email LIKE '%@%'"];
    const args: Array<string | number> = [];

    if (filter.audience === "non_buyers") {
      conds.push(
        `NOT EXISTS (
          SELECT 1 FROM access_grants g
           WHERE g.revoked = 0
             AND (g.user_id = u.id OR LOWER(TRIM(COALESCE(g.email, ''))) = LOWER(TRIM(u.email)))
        )`
      );
    }
    if (filter.regFrom) {
      conds.push("u.created_at >= ?");
      args.push(`${filter.regFrom} 00:00:00`);
    }
    if (filter.regTo) {
      conds.push("u.created_at <= ?");
      args.push(`${filter.regTo} 23:59:59`);
    }
    if (filter.activityMode === "active_within" && filter.activityDays > 0) {
      conds.push("u.last_login_at >= datetime('now','localtime', ?)");
      args.push(`-${filter.activityDays} days`);
    } else if (filter.activityMode === "inactive_over" && filter.activityDays > 0) {
      conds.push("(u.last_login_at IS NULL OR u.last_login_at < datetime('now','localtime', ?))");
      args.push(`-${filter.activityDays} days`);
    }

    rawList = db
      .prepare(
        `SELECT LOWER(TRIM(u.email)) AS email,
                COALESCE(u.nickname, '') AS nickname,
                u.id AS userId
           FROM users u
          WHERE ${conds.join(" AND ")}
          GROUP BY LOWER(TRIM(u.email))
          ORDER BY u.created_at DESC
          LIMIT ?`
      )
      .all(...args, MAX_BROADCAST + 100) as Recipient[];
  }

  // 过滤手动排除名单与退订名单
  const excludeSet = new Set(filter.excludeEmails);
  const optOutSet = filter.includeOptOut ? new Set<string>() : getOptOutEmailSet();

  let excludedOptOutCount = 0;
  const filtered: Recipient[] = [];
  for (const r of rawList) {
    if (excludeSet.has(r.email)) continue;
    if (optOutSet.has(r.email)) {
      excludedOptOutCount += 1;
      continue;
    }
    filtered.push(r);
  }

  const capped = filtered.length > MAX_BROADCAST;
  return {
    recipients: filtered.slice(0, MAX_BROADCAST),
    projectTitle,
    excludedOptOutCount,
    capped,
  };
}

function buildAudienceLabel(filter: AudienceFilter, projectTitle: string): string {
  const base =
    filter.audience === "custom"
      ? "指定用户/邮箱"
      : filter.audience === "project_buyers"
        ? `项目「${projectTitle || filter.projectIds.join(",")}」已购用户`
        : filter.audience === "all_buyers"
          ? "全站已购用户"
          : filter.audience === "non_buyers"
            ? "已注册未购潜客"
            : "全站活跃注册用户";

  const tags: string[] = [];
  if (filter.regFrom || filter.regTo) tags.push(`注册:${filter.regFrom || "*"}~${filter.regTo || "*"}`);
  if (filter.buyFrom || filter.buyTo) tags.push(`购买:${filter.buyFrom || "*"}~${filter.buyTo || "*"}`);
  if (filter.activityMode === "active_within" && filter.activityDays > 0) {
    tags.push(`近${filter.activityDays}天活跃`);
  } else if (filter.activityMode === "inactive_over" && filter.activityDays > 0) {
    tags.push(`超${filter.activityDays}天未登录`);
  }
  return tags.length > 0 ? `${base}（${tags.join(" · ")}）` : base;
}

/** 预览受众人数、名单明细、可选项目列表以及站内用户搜索 */
export async function GET(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;

  const sp = req.nextUrl.searchParams;
  const userSearch = (sp.get("userSearch") || "").trim();

  // 站内用户搜索接口（供指定用户多选器使用）
  if (sp.get("mode") === "users") {
    const db = getDb();
    const rows = userSearch
      ? db
          .prepare(
            `SELECT id, email, nickname, created_at, last_login_at, marketing_opt_out
               FROM users
              WHERE status = 'active' AND (email LIKE ? OR nickname LIKE ?)
              ORDER BY id DESC
              LIMIT 30`
          )
          .all(`%${userSearch}%`, `%${userSearch}%`)
      : db
          .prepare(
            `SELECT id, email, nickname, created_at, last_login_at, marketing_opt_out
               FROM users
              WHERE status = 'active'
              ORDER BY id DESC
              LIMIT 30`
          )
          .all();
    return NextResponse.json({ users: rows });
  }

  const projectIds = parseIdList(sp.get("projectIds") || sp.get("projectId") || "");
  const actMode = sp.get("activityMode");
  const filter: AudienceFilter = {
    audience: normalizeAudience(sp.get("audience")),
    projectIds,
    userIds: parseIntList(sp.get("userIds") || ""),
    customEmails: parseEmailList(sp.get("customEmails") || ""),
    excludeEmails: parseEmailList(sp.get("excludeEmails") || ""),
    regFrom: normalizeDate(sp.get("regFrom")),
    regTo: normalizeDate(sp.get("regTo")),
    buyFrom: normalizeDate(sp.get("buyFrom")),
    buyTo: normalizeDate(sp.get("buyTo")),
    activityMode:
      actMode === "active_within" || actMode === "inactive_over" ? actMode : "",
    activityDays: Math.max(0, Math.min(Number(sp.get("activityDays") || 0) || 0, 3650)),
    includeOptOut: sp.get("includeOptOut") === "1",
  };

  const { recipients, projectTitle, excludedOptOutCount, capped } = resolveRecipients(filter);
  const projects = getDb()
    .prepare("SELECT id, title FROM projects ORDER BY updated_at DESC")
    .all();

  return NextResponse.json({
    count: recipients.length,
    capped,
    excludedOptOutCount,
    sampleEmails: recipients.slice(0, 5).map((r) => r.email),
    recipients: recipients.slice(0, 150),
    projectTitle,
    projects,
  });
}

/** 主动群发（先原子落库批次与待发队列，再按节流速率后台投递或定时触发） */
export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const audience = normalizeAudience(body.audience);
  const projectIds = parseIdList(body.projectIds ?? body.projectId);
  const actMode = String(body.activityMode ?? "");
  const filter: AudienceFilter = {
    audience,
    projectIds,
    userIds: parseIntList(body.userIds),
    customEmails: parseEmailList(body.customEmails),
    excludeEmails: parseEmailList(body.excludeEmails),
    regFrom: normalizeDate(body.regFrom),
    regTo: normalizeDate(body.regTo),
    buyFrom: normalizeDate(body.buyFrom),
    buyTo: normalizeDate(body.buyTo),
    activityMode:
      actMode === "active_within" || actMode === "inactive_over" ? actMode : "",
    activityDays: Math.max(0, Math.min(Number(body.activityDays || 0) || 0, 3650)),
    includeOptOut: Boolean(body.includeOptOut),
  };

  const subjectTpl = String(body.subject ?? "").trim().slice(0, 200);
  const bodyTpl = String(body.body ?? "").trim().slice(0, 10000);
  const throttleMs = Math.min(Math.max(Number(body.throttleMs ?? 400) || 400, 100), 3000);
  const includeUnsubscribe = body.includeUnsubscribe !== false;
  const theme = normalizeEmailTheme(body.theme, "brand");

  let scheduledAt: string | null = null;
  if (body.scheduledAt) {
    const ms = Date.parse(String(body.scheduledAt));
    if (!Number.isFinite(ms)) {
      return NextResponse.json({ error: "定时发送时间格式无效" }, { status: 400 });
    }
    if (ms <= Date.now() + 30_000) {
      return NextResponse.json({ error: "定时发送时间需晚于当前时间至少 1 分钟" }, { status: 400 });
    }
    scheduledAt = new Date(ms).toISOString();
  }

  if (!subjectTpl || !bodyTpl) {
    return NextResponse.json({ error: "邮件主题和正文不能为空" }, { status: 400 });
  }
  if (audience === "project_buyers" && projectIds.length === 0) {
    return NextResponse.json({ error: "请至少选择一个目标项目" }, { status: 400 });
  }
  if (audience === "custom" && filter.userIds.length === 0 && filter.customEmails.length === 0) {
    return NextResponse.json({ error: "请至少选择一名用户或输入一个收件邮箱" }, { status: 400 });
  }

  const { recipients, projectTitle } = resolveRecipients(filter);
  if (recipients.length === 0) {
    return NextResponse.json(
      { error: "当前筛选条件下没有可发送的收件人邮箱" },
      { status: 400 }
    );
  }

  const settings = getSettings();
  const siteName = settings.site_name || "本站";
  const siteUrl = settings.site_url || "";

  const messages = recipients.map((r) => {
    const vars = {
      siteName,
      siteUrl,
      projectTitle,
      email: r.email,
      nickname: r.nickname,
    };
    return {
      recipient: r.email,
      subject: renderTemplateVars(subjectTpl, vars),
      body: renderTemplateVars(bodyTpl, vars),
    };
  });

  const audienceLabel = buildAudienceLabel(filter, projectTitle);
  const { campaignId, queued } = enqueueBroadcastCampaign({
    subject: subjectTpl,
    audienceType: audience,
    audienceLabel,
    audienceFilterJson: JSON.stringify(filter),
    scheduledAt,
    throttleMs,
    includeUnsubscribe,
    theme,
    createdBy: session.username,
    messages,
  });

  if (!scheduledAt) {
    kickBroadcastWorker();
  }

  logAdmin(
    session,
    "email.broadcast",
    `批次 #${campaignId} (${queued} 人)`,
    `${scheduledAt ? `预约定时群发（${scheduledAt}）` : "发起邮件群发"}：${audienceLabel}，主题：${subjectTpl}`,
    getClientIp(req)
  );

  return NextResponse.json({
    ok: true,
    campaignId,
    queued,
    scheduledAt,
    message: scheduledAt
      ? `已创建定时群发批次 #${campaignId}（${queued} 封），将于 ${new Date(scheduledAt).toLocaleString("zh-CN", { hour12: false })} 自动投递`
      : `已创建群发批次 #${campaignId}（${queued} 封），正在按 ${throttleMs}ms 节流投递，可在「群发批次」或「发件箱」查看进度`,
  });
}
