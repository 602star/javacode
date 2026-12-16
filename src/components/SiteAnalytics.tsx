"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";

/**
 * 白名单第三方统计挂载器（仅在前台公开页面加载，自动跳过 /admin 后台）。
 * 所有 ID / URL 均经过严格正则校验，防止后台配置误填或注入任意脚本。
 */
export default function SiteAnalytics({
  gaId,
  baiduId,
  umamiUrl,
  umamiId,
}: {
  gaId?: string;
  baiduId?: string;
  umamiUrl?: string;
  umamiId?: string;
}) {
  const pathname = usePathname() || "";
  if (pathname.startsWith("/admin")) return null;

  const safeGa =
    gaId && /^G-[A-Z0-9]{4,20}$/i.test(gaId.trim()) ? gaId.trim() : "";
  const safeBaidu =
    baiduId && /^[a-f0-9]{16,64}$/i.test(baiduId.trim()) ? baiduId.trim() : "";
  const safeUmamiUrl =
    umamiUrl && /^https:\/\/[^\s"'<>]+$/i.test(umamiUrl.trim())
      ? umamiUrl.trim()
      : "";
  const safeUmamiId =
    umamiId && /^[a-zA-Z0-9-]{8,64}$/.test(umamiId.trim())
      ? umamiId.trim()
      : "";

  return (
    <>
      {safeGa && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(safeGa)}`}
            strategy="afterInteractive"
          />
          <Script id="ga4-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(safeGa)});`}
          </Script>
        </>
      )}

      {safeBaidu && (
        <Script
          id="baidu-hm"
          src={`https://hm.baidu.com/hm.js?${encodeURIComponent(safeBaidu)}`}
          strategy="afterInteractive"
        />
      )}

      {safeUmamiUrl && safeUmamiId && (
        <Script
          id="umami-analytics"
          src={safeUmamiUrl}
          data-website-id={safeUmamiId}
          strategy="afterInteractive"
        />
      )}
    </>
  );
}
