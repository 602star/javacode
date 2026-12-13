"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const VISITOR_KEY_STORAGE = "cn_obs_vid";

function getOrCreateVisitorKey(): string | undefined {
  try {
    // 尊重浏览器 Do Not Track 信号
    if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") {
      return undefined;
    }
    let id = window.localStorage.getItem(VISITOR_KEY_STORAGE);
    if (!id || id.length < 8) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "")
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      id = rand.slice(0, 32);
      window.localStorage.setItem(VISITOR_KEY_STORAGE, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

// 前台访问埋点：路由变化时上报一次（StrictMode 双调用已用 ref 去重）
export default function ViewTracker() {
  const pathname = usePathname();
  const last = useRef<string>("");

  useEffect(() => {
    if (!pathname) return;
    if (pathname.startsWith("/admin") || pathname.startsWith("/api")) return;
    if (last.current === pathname) return;
    last.current = pathname;

    const visitorKey = getOrCreateVisitorKey();
    const eventId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: pathname,
        title: typeof document !== "undefined" ? document.title : "",
        visitorKey,
        eventId,
      }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  return null;
}
