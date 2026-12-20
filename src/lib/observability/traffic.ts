import { createHmac } from "node:crypto";
import { getObsDb } from "@/lib/obs-db";
import { getSessionSecret } from "@/lib/secret";
import { client } from "./audience";
import { normalizeRoute } from "./http-metrics";

/**
 * 网站访问分析采集与聚合（设计基线 5.5 / 12.3）。
 *
 * 口径与隐私原则：
 * - 严格区分网站访问分析（PV/UV/会话/活跃/地区）与 API 性能指标、登录审计；
 * - 常见爬虫与探针按 UA 过滤并统计被排除数量；
 * - 客户端 visitorKey 经服务端 HMAC 派生为不可逆 visitor_hash，不长期存原始 IP；
 * - 地区由 HTTP 采集层根据可信代理头和离线 IP 库给出，明细不含原始 IP；
 * - UV 按窗口去重（绝不把各小时 UV 简单相加），活跃访客明确定义为“近 5/30 分钟活跃”。
 */

const BOT_UA_RE =
  /(bot|crawler|spider|slurp|bingpreview|mediapartners|facebookexternalhit|headlesschrome|phantomjs|python-requests|curl\/|wget\/|go-http-client|uptime|pingdom|healthcheck|lighthouse)/i;

const SESSION_IDLE_MS = 30 * 60 * 1000;

const g = globalThis as unknown as {
  __obsBotExcludedTotal?: number;
  __obsRecentEventIds?: Map<string, number>;
};

export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua || ua.trim().length < 8) return true;
  return BOT_UA_RE.test(ua);
}

export function getBotExcludedTotal(): number {
  return g.__obsBotExcludedTotal ?? 0;
}

function isDuplicateEvent(eventId: string | null | undefined): boolean {
  if (!eventId) return false;
  if (!g.__obsRecentEventIds) g.__obsRecentEventIds = new Map();
  const map = g.__obsRecentEventIds;
  const now = Date.now();
  if (map.size > 5000) {
    for (const [k, ts] of map) {
      if (now - ts > 60_000) map.delete(k);
    }
  }
  const prev = map.get(eventId);
  if (prev && now - prev < 30_000) return true;
  map.set(eventId, now);
  return false;
}

function deriveVisitorHash(seed: string): string {
  return createHmac("sha256", getSessionSecret()).update(`visitor:${seed}`).digest("hex").slice(0, 24);
}

function hourBucketIso(date = new Date()): string {
  const d = new Date(date);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

export function extractCountryCode(headers: Headers): string {
  const raw =
    headers.get("cf-ipcountry") || headers.get("x-vercel-ip-country") || headers.get("x-country-code") || "";
  const code = raw.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1") {
    return code;
  }
  return "ZZ";
}

export function recordTrafficPageView(opts: {
  path: string;
  eventId?: string | null;
  visitorKey?: string | null;
  userId?: number | null;
  ip?: string | null;
  userAgent?: string | null;
  region?: string;
  source?: string;
  requestId?: string;
}): { recorded: boolean; reason?: string } {
  if (isBotUserAgent(opts.userAgent)) {
    g.__obsBotExcludedTotal = (g.__obsBotExcludedTotal ?? 0) + 1;
    return { recorded: false, reason: "bot_excluded" };
  }

  if (isDuplicateEvent(opts.eventId)) {
    return { recorded: false, reason: "duplicate_event" };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const bucketAt = hourBucketIso(now);
  const pathTemplate = normalizeRoute(opts.path || "/").slice(0, 200);
  const countryCode = opts.region || "未知";

  // 保持同一浏览器登录前后的会话连续。
  const identitySeed =
    opts.visitorKey && /^[a-z0-9_-]{8,64}$/i.test(opts.visitorKey)
      ? "v:" + opts.visitorKey
      : opts.userId
        ? "u:" + opts.userId
        : "anon:" + nowIso.slice(0, 10) + opts.ip + opts.userAgent;
  const visitorHash = deriveVisitorHash(identitySeed);

  try {
    const db = getObsDb();
    const prev = db
      .prepare(`SELECT last_seen_at, last_session_at FROM obs_visitor_seen WHERE visitor_hash = ?`)
      .get(visitorHash) as { last_seen_at: string; last_session_at: string } | undefined;

    let isNewSession = 1;
    if (prev) {
      const lastSeenMs = Date.parse(prev.last_seen_at);
      if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs < SESSION_IDLE_MS) {
        isNewSession = 0;
      }
    }

    const tx = db.transaction(() => {
      db.prepare(
        `
        INSERT INTO obs_visitor_seen (
          visitor_hash, first_seen_at, last_seen_at, last_session_at,
          last_path, country_code, is_logged_in
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(visitor_hash) DO UPDATE SET
          last_seen_at = excluded.last_seen_at,
          last_session_at = CASE WHEN ? = 1 THEN excluded.last_session_at ELSE obs_visitor_seen.last_session_at END,
          last_path = excluded.last_path,
          country_code = CASE WHEN excluded.country_code != 'ZZ' THEN excluded.country_code ELSE obs_visitor_seen.country_code END,
          is_logged_in = CASE WHEN excluded.is_logged_in = 1 THEN 1 ELSE obs_visitor_seen.is_logged_in END
      `,
      ).run(
        visitorHash,
        nowIso,
        nowIso,
        nowIso,
        pathTemplate,
        countryCode,
        opts.userId ? 1 : 0,
        isNewSession,
      );

      const session = isNewSession ? nowIso : prev!.last_session_at;
      const { device, os, browser } = client(opts.userAgent || "");
      const project = opts.path.match(/^\/project\/([\w-]+)\/?$/)?.[1] || null;
      db.prepare(
        "INSERT INTO obs_visits(at,visitor,session,kind,path,project,region,source,device,browser,os,logged,entry,request_id) VALUES(?,?,?,'view',?,?,?,?,?,?,?,?,?,?)",
      ).run(
        nowIso,
        visitorHash,
        visitorHash + "." + session,
        opts.path,
        project,
        countryCode,
        opts.source || "直接访问",
        device,
        browser,
        os,
        opts.userId ? 1 : 0,
        isNewSession,
        opts.requestId ?? null,
      );
      const insert = db.prepare(`
        INSERT INTO obs_traffic_buckets (
          bucket_at, granularity, path_template, country_code, pv, session_starts
        ) VALUES (?, ?, ?, ?, 1, ?)
        ON CONFLICT(bucket_at, granularity, path_template, country_code) DO UPDATE SET
          pv = obs_traffic_buckets.pv + 1,
          session_starts = obs_traffic_buckets.session_starts + excluded.session_starts
      `);
      insert.run(bucketAt, "hour", pathTemplate, countryCode, isNewSession);
      insert.run(nowIso.slice(0, 16) + ":00.000Z", "minute", pathTemplate, countryCode, isNewSession);
      insert.run(nowIso.slice(0, 10) + "T00:00:00.000Z", "day", pathTemplate, countryCode, isNewSession);
    });
    tx();
    return { recorded: true };
  } catch {
    return { recorded: false, reason: "db_error" };
  }
}

export function recordAction(opts: {
  visitorKey: string;
  kind: "bundle" | "register" | "redeem" | "download" | "redirect" | "partial";
  project: string | null;
  requestId: string;
}) {
  if (!/^[a-z0-9_-]{8,64}$/i.test(opts.visitorKey)) return;
  try {
    getObsDb()
      .prepare(
        `INSERT INTO obs_visits(at,visitor,session,kind,path,project,region,source,device,browser,os,logged,entry,request_id)
      SELECT ?,visitor,session,?,path,?,region,source,device,browser,os,logged,0,?
      FROM obs_visits WHERE visitor=? AND kind='view' AND at>=? ORDER BY at DESC,id DESC LIMIT 1`,
      )
      .run(
        new Date().toISOString(),
        opts.kind,
        opts.project,
        opts.requestId,
        deriveVisitorHash("v:" + opts.visitorKey),
        new Date(Date.now() - SESSION_IDLE_MS).toISOString(),
      );
  } catch {
    /* 统计失败不影响交付 */
  }
}

export const COUNTRY_LABELS: Record<string, string> = {
  CN: "中国大陆",
  HK: "中国香港",
  TW: "中国台湾",
  US: "美国",
  SG: "新加坡",
  JP: "日本",
  KR: "韩国",
  GB: "英国",
  DE: "德国",
  CA: "加拿大",
  AU: "澳大利亚",
  ZZ: "未知 / 未配置地区头",
};
