import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";

// 前台访问埋点：记录每次页面浏览（跳过后台/接口/静态资源）
export async function POST(req: NextRequest) {
  let body: { path?: string; title?: string };
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const rawPath = String(body.path ?? "").slice(0, 500);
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
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null;
  const ua = (req.headers.get("user-agent") || "").slice(0, 300) || null;

  try {
    getDb()
      .prepare(
        "INSERT INTO page_views (path, title, ip, user_agent) VALUES (?, ?, ?, ?)"
      )
      .run(path, title, ip, ua);
  } catch {
    // 埋点失败不影响页面
  }

  return NextResponse.json({ ok: true });
}
