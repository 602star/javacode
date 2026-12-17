"use client";

import { useEffect } from "react";

/**
 * 读取当前 URL 查询参数（仅客户端安全调用；SSR 时返回默认值）。
 */
export function readUrlParam(key: string, fallback = ""): string {
  if (typeof window === "undefined") return fallback;
  const v = new URLSearchParams(window.location.search).get(key);
  return v !== null ? v : fallback;
}

export function readUrlInt(key: string, fallback: number): number {
  const raw = readUrlParam(key, "");
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * 将后台列表筛选状态同步到浏览器地址栏（replaceState，不触发整页重载），
 * 让刷新页面或从详情页点返回时保留筛选条件、时间范围与页码。
 */
export function useSyncUrlParams(
  params: Record<string, string | number>,
  enabled = true
) {
  const serialized = JSON.stringify(params);
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const parsed = JSON.parse(serialized) as Record<string, string | number>;
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(parsed)) {
      const str = String(v ?? "").trim();
      if (!str) continue;
      if (k === "page" && str === "1") continue;
      if (k === "pageSize" && str === "20") continue;
      sp.set(k, str);
    }
    const qs = sp.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [serialized, enabled]);
}
