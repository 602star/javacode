import { getDb } from "./db";

let cacheSet: Set<string> | null = null;
let cacheAt = 0;
const CACHE_TTL_MS = 5000;

export function invalidateIpBlacklistCache(): void {
  cacheSet = null;
  cacheAt = 0;
}

export function isIpBlocked(ip: string | null | undefined): boolean {
  const norm = (ip ?? "").trim();
  if (!norm) return false;
  const now = Date.now();
  if (!cacheSet || now - cacheAt > CACHE_TTL_MS) {
    try {
      const rows = getDb()
        .prepare("SELECT ip FROM ip_blacklist")
        .all() as Array<{ ip: string }>;
      cacheSet = new Set(rows.map((r) => r.ip.trim()));
      cacheAt = now;
    } catch {
      return false;
    }
  }
  return cacheSet.has(norm);
}

// 进程内下载并发计数（单 IP 最多同时 4 个活跃下载流，防止多线程下载器打满带宽）
const activeDownloads = new Map<string, number>();
const MAX_CONCURRENT_DOWNLOADS_PER_IP = 4;

export function acquireDownloadSlot(ip: string | null | undefined): boolean {
  const key = (ip ?? "").trim() || "unknown";
  const cur = activeDownloads.get(key) ?? 0;
  if (cur >= MAX_CONCURRENT_DOWNLOADS_PER_IP) return false;
  activeDownloads.set(key, cur + 1);
  return true;
}

export function releaseDownloadSlot(ip: string | null | undefined): void {
  const key = (ip ?? "").trim() || "unknown";
  const cur = activeDownloads.get(key) ?? 0;
  if (cur <= 1) activeDownloads.delete(key);
  else activeDownloads.set(key, cur - 1);
}
