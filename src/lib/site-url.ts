import { getSetting } from "./settings";

/**
 * 站点对外地址（用于 sitemap、robots、OG、邮件里的绝对链接）。
 *
 * 规则：后台「站点设置 → 站点地址」优先；留空时回退到传入的请求 origin；
 * 都没有时回退到一个占位域名（避免产出 `/project/1` 这类相对 URL 导致 SEO 失效）。
 *
 * @param fallbackOrigin 请求的 origin，如 req.nextUrl.origin
 */
export function getSiteUrl(fallbackOrigin?: string): string {
  let configured = "";
  try {
    configured = (getSetting("site_url") || "").trim();
  } catch {
    // 数据库尚未初始化时忽略，走 fallback
    configured = "";
  }

  const stripped = (v: string) => v.replace(/\/+$/, "");

  if (configured) {
    // 容错：用户可能只填了域名，没写协议
    const withProto = /^https?:\/\//i.test(configured)
      ? configured
      : `https://${configured}`;
    return stripped(withProto);
  }

  if (fallbackOrigin) return stripped(fallbackOrigin);

  return "https://codenice.cn";
}