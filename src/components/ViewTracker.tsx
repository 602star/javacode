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
    const internal = !!last.current;
    last.current = pathname;

    if (navigator.doNotTrack === "1") return;
    const visitorKey = getOrCreateVisitorKey();
    if (visitorKey && /^[a-z0-9_-]{8,64}$/i.test(visitorKey)) {
      document.cookie =
        "cn_obs_vid=" +
        visitorKey +
        "; Path=/; SameSite=Lax; Max-Age=2592000" +
        (location.protocol === "https:" ? "; Secure" : "");
    }
    const eventId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    let referrer = "";
    try {
      referrer = internal ? location.origin : new URL(document.referrer).origin;
    } catch {
      /* 无来源 */
    }
    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: pathname,
        referrer,
        title: typeof document !== "undefined" ? document.title : "",
        visitorKey,
        eventId,
      }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/" || navigator.doNotTrack === "1" || !("IntersectionObserver" in window)) return;
    const section = document.getElementById("bundles");
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "bundle", visitorKey: getOrCreateVisitorKey() }),
        keepalive: true,
      }).catch(() => {});
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [pathname]);

  return null;
}
