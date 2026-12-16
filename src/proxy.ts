import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Next.js 16 Proxy：为 Cookie 鉴权的写接口提供显式 CSRF 防护（Origin / Sec-Fetch-Site）。
 * - 放行 GET/HEAD/OPTIONS；
 * - 若携带 Origin，必须与请求自身 Host（或 X-Forwarded-Host）一致；
 * - 若携带 Sec-Fetch-Site 且为 cross-site，一律拒绝。
 */
export function proxy(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) {
    return NextResponse.next();
  }

  const fetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (fetchSite === "cross-site") {
    return NextResponse.json(
      { error: "跨站请求被拒绝（CSRF 防护）" },
      { status: 403 }
    );
  }

  const origin = req.headers.get("origin");
  if (origin) {
    const allowedHosts = new Set<string>();
    const reqHost = req.headers.get("host");
    if (reqHost) allowedHosts.add(reqHost.toLowerCase());
    const fwdHost = req.headers.get("x-forwarded-host");
    if (fwdHost) {
      for (const h of fwdHost.split(",")) {
        const trimmed = h.trim().toLowerCase();
        if (trimmed) allowedHosts.add(trimmed);
      }
    }
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
        return NextResponse.json(
          { error: "请求来源不匹配（CSRF 防护）" },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "无效的 Origin 请求头" },
        { status: 403 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/admin/:path*", "/api/user/:path*"],
};
