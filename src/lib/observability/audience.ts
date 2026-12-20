import { isIP } from "node:net";
import { IP2Region } from "ip2region/node";

export function maskIp(raw: string | null) {
  const ip = raw?.replace(/^::ffff:/i, "") || "";
  if (ip.endsWith(".*.*") || ip.endsWith(":*")) return ip;
  if (isIP(ip) === 4) return ip.split(".").slice(0, 2).join(".") + ".*.*";
  if (isIP(ip) === 6)
    return new URL("http://[" + ip + "]").hostname.slice(1, -1).split(":").slice(0, 2).join(":") + ":*";
  return null;
}

const lookups = new Map<number, IP2Region>();
export function regionFor(raw: string, country = "ZZ") {
  const ip = raw.replace(/^::ffff:/i, "");
  const family = isIP(ip);
  const cdn =
    country !== "ZZ" && /^[A-Z]{2}$/.test(country)
      ? new Intl.DisplayNames("zh-CN", { type: "region" }).of(country)
      : "";
  if (!family) return cdn || "未知";
  if (
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i.test(
      ip,
    )
  )
    return cdn || "局域网";
  try {
    if (!lookups.has(family)) lookups.set(family, new IP2Region({ families: [family === 4 ? 4 : 6] }));
    const info = lookups.get(family)!.lookup(ip);
    if (cdn && info?.country?.code !== country) return cdn;
    return (
      [
        ...new Set(
          [cdn || info?.country?.name, info?.subdivisions?.[0]?.name, info?.city?.name].filter(Boolean),
        ),
      ].join(" ") || "未知"
    );
  } catch {
    return cdn || "未知";
  }
}

export function client(ua: string) {
  const device = /ipad|tablet|android(?!.*mobile)/i.test(ua)
    ? "平板"
    : /mobile|iphone/i.test(ua)
      ? "手机"
      : ua
        ? "电脑"
        : "未知";
  const os = /android/i.test(ua)
    ? "Android"
    : /iphone|ipad/i.test(ua)
      ? "iOS"
      : /windows/i.test(ua)
        ? "Windows"
        : /macintosh/i.test(ua)
          ? "macOS"
          : /linux/i.test(ua)
            ? "Linux"
            : "其他";
  const browser = /micromessenger/i.test(ua)
    ? "微信"
    : /edg/i.test(ua)
      ? "Edge"
      : /firefox|fxios/i.test(ua)
        ? "Firefox"
        : /chrome|crios/i.test(ua)
          ? "Chrome"
          : /safari/i.test(ua)
            ? "Safari"
            : "其他";
  return { device, os, browser };
}

export function sourceHost(ref: unknown, host: string) {
  try {
    const u = new URL(String(ref).slice(0, 2048));
    if (!/^https?:$/.test(u.protocol)) return "直接访问";
    return u.host === host ? "站内" : u.hostname.slice(0, 120);
  } catch {
    return "直接访问";
  }
}

export function safePath(raw: string) {
  const path = raw
    .split(/[?#]/)[0]
    .slice(0, 240)
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/");
  if (/^\/api\/download\//i.test(path)) return "/api/download/:token";
  if (/^\/admin-gate\//i.test(path)) return "/admin-gate/:hidden";
  return path.replace(/\/[^/]{40,}/g, "/:hidden");
}
