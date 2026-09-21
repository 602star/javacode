"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// 前台访问埋点：路由变化时上报一次（StrictMode 双调用已用 ref 去重）
export default function ViewTracker() {
  const pathname = usePathname();
  const last = useRef<string>("");

  useEffect(() => {
    if (!pathname) return;
    if (pathname.startsWith("/admin") || pathname.startsWith("/api")) return;
    if (last.current === pathname) return;
    last.current = pathname;

    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: pathname,
        title: typeof document !== "undefined" ? document.title : "",
      }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  return null;
}
