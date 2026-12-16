import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { getUserSession } from "@/lib/user-auth";
import {
  extractCountryCode,
  isBotUserAgent,
  recordTrafficPageView,
} from "@/lib/observability/traffic";

// 埋点限流：单 IP + 全站兜底，避免脚本轮换假 IP 刷爆数据库
const checkRate = createGuardedLimiter({
  perIpMax: 120,
  windowMs: 60 * 1000,
  globalMax: 3000,
});

// 前台访问埋点：记录每次页面浏览（跳过后台/接口/静态资源）
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!checkRate(ip).ok) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  let body: {
    path?: string;
    title?: string;
    visitorKey?: string;
    eventId?: string;
  };
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const rawPath = String(body.path ?? "").split("?")[0].slice(0, 500);
  const path = rawPath || "/";

  // 只统计前台页面，后台/接口/资源不记录
  if (
    path.startsWith("/admin") ||
    path.startsWith("/api") ||
    path.startsWith("/_next") ||
    path === "/favicon.ico"
  ) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const title = String(body.title ?? "").slice(0, 200) || null;
  const ua = (req.headers.get("user-agent") || "").slice(0, 300) || null;
  const countryCode = extractCountryCode(req.headers);

  let userId: number | null = null;
  try {
    const user = await getUserSession();
    userId = user?.id ?? null;
  } catch {
    userId = null;
  }

  // 写入新版访问分析聚合桶与访客去重表（含 Bot 过滤与隐私哈希）
  const trackRes = recordTrafficPageView({
    path,
    eventId: typeof body.eventId === "string" ? body.eventId.slice(0, 64) : null,
    visitorKey: typeof body.visitorKey === "string" ? body.visitorKey.slice(0, 64) : null,
    userId,
    ip,
    userAgent: ua,
    countryCode,
  });

  // 兼容旧仪表盘 page_views（仅非 Bot 才写入，不写原始 IP 以满足隐私最小化）
  if (trackRes.recorded || !isBotUserAgent(ua)) {
    try {
      getDb()
        .prepare(
          "INSERT INTO page_views (path, title, ip, user_agent) VALUES (?, ?, NULL, ?)"
        )
        .run(path, title, ua);
    } catch {
      // 埋点失败不影响页面
    }
  }

  return NextResponse.json({ ok: true });
}
