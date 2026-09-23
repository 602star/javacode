import type { NextRequest } from "next/server";

type Bucket = { count: number; resetAt: number };

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
};

// 进程内简易限流：单实例部署够用。
// 多实例 / Serverless 部署请替换为 Redis 或网关层限流。
export function createRateLimiter(max: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();
  let lastSweep = 0;

  return function check(key: string): RateLimitResult {
    const now = Date.now();

    // 防止 Map 无限增长。
    // 注意：不能整体 clear() —— 攻击者只要把 key 数量推到阈值，
    // 就能一次清空所有已受限 IP 的计数，等于给自己重置配额。
    // 改为淘汰过期项；仍超限则按插入顺序淘汰最旧的一批。
    if (now - lastSweep > windowMs || buckets.size > 10000) {
      lastSweep = now;
      for (const [k, b] of buckets) {
        if (now >= b.resetAt) buckets.delete(k);
      }
      if (buckets.size > 10000) {
        const overflow = buckets.size - 10000;
        let i = 0;
        for (const k of buckets.keys()) {
          if (i++ >= overflow) break;
          buckets.delete(k);
        }
      }
    }

    const b = buckets.get(key);
    if (!b || now >= b.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { ok: true, remaining: max - 1, retryAfterSec: 0 };
    }
    if (b.count >= max) {
      return {
        ok: false,
        remaining: 0,
        retryAfterSec: Math.ceil((b.resetAt - now) / 1000),
      };
    }
    b.count += 1;
    return { ok: true, remaining: max - b.count, retryAfterSec: 0 };
  };
}

/**
 * 组合限流：按 IP 限 + 全站兜底。
 *
 * 仅按 IP 限流是可以绕过的：X-Forwarded-For 是普通请求头，客户端能自行
 * 伪造，每次换一个假地址即可拿到全新配额。因此额外加一道不分 IP 的
 * 全局上限，把「轮换 IP 刷接口」的总速率压住。
 *
 * 全局额度需明显高于正常流量，否则会误伤真实用户：
 * 它只负责兜底，精细控制仍交给按 IP 的那一层。
 */
export function createGuardedLimiter(opts: {
  perIpMax: number;
  windowMs: number;
  globalMax: number;
}) {
  const perIp = createRateLimiter(opts.perIpMax, opts.windowMs);
  const global = createRateLimiter(opts.globalMax, opts.windowMs);

  return function check(ip: string): RateLimitResult {
    const g = global("__global__");
    if (!g.ok) return g;
    return perIp(ip);
  };
}

/**
 * 取客户端标识，用于限流分桶。
 *
 * 取 X-Forwarded-For 的**最右段**（最靠近服务端的一项）：
 * - 反向代理用 $proxy_add_x_forwarded_for（追加）时，最右段是代理看到的
 *   真实客户端地址，伪造的左侧内容会被忽略；
 * - 反向代理用 $remote_addr（覆写）时，整个头就是真实地址；
 * - 服务端直连且客户端未带该头时，Next 会填入 socket 地址。
 *
 * 注意：若服务直连公网，攻击者仍可自行伪造整个头。这种情况下由
 * createGuardedLimiter 的全局兜底限制总速率，不依赖 IP 的准确性。
 */
export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const parts = fwd
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}