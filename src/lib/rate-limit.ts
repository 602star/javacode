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

function normalizeIp(raw: string): string {
  const s = raw.trim();
  // 处理 IPv4-mapped IPv6（::ffff:127.0.0.1）
  if (s.toLowerCase().startsWith("::ffff:")) return s.slice(7);
  return s;
}

function ipToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (parts.some((n) => n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function isIpInRule(ip: string, rule: string): boolean {
  const target = normalizeIp(ip);
  const r = normalizeIp(rule);
  if (!r) return false;
  if (r === "*" || r === target) return true;
  if (r.includes("/")) {
    const [net, bitsStr] = r.split("/");
    const bits = Number(bitsStr);
    const ipInt = ipToInt(target);
    const netInt = ipToInt(net);
    if (ipInt === null || netInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) {
      return false;
    }
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
  }
  return false;
}

export function isTrustedPeer(ip: string) {
  return getTrustedProxies().some(rule => isIpInRule(ip, rule));
}

function getTrustedProxies(): string[] {
  const raw = process.env.TRUSTED_PROXIES ?? "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 取客户端真实 IP（遵循可信反向代理边界）。
 *
 * - 若配置了 TRUSTED_PROXIES（如 "127.0.0.1,10.0.0.0/8,172.16.0.0/12"），
 *   从 X-Forwarded-For 最右端向左剥离所有可信代理 IP，返回第一个非代理 IP；
 * - 未配置时，取 X-Forwarded-For 最右段（单层反代追加的真实对端地址），
 *   忽略客户端可能伪造的左侧段。
 */
export function getClientIp(req: Pick<NextRequest, "headers">): string {
  const trusted = getTrustedProxies();
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const parts = fwd
      .split(",")
      .map((s) => normalizeIp(s))
      .filter(Boolean);
    if (parts.length > 0) {
      if (trusted.length > 0) {
        for (let i = parts.length - 1; i >= 0; i--) {
          if (!trusted.some((rule) => isIpInRule(parts[i], rule))) {
            return parts[i];
          }
        }
        return parts[0];
      }
      return parts[parts.length - 1];
    }
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp?.trim()) return normalizeIp(realIp);
  return "unknown";
}