import type { Metadata } from "next";
import { Inter, Noto_Serif_SC } from "next/font/google";
import "./globals.css";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import AnnouncementBar from "@/components/AnnouncementBar";
import FloatingContact from "@/components/FloatingContact";
import SiteChrome from "@/components/SiteChrome";
import ViewTracker from "@/components/ViewTracker";
import SiteAnalytics from "@/components/SiteAnalytics";
import JsonLd from "@/components/JsonLd";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const notoSerif = Noto_Serif_SC({
  variable: "--font-noto-serif",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

// 站点标题 / 描述由后台设置驱动
export function generateMetadata(): Metadata {
  const s = getSettings();
  const name = s.site_name || "青戈技术小栈";
  const tagline = s.site_tagline || "优质原创计算机实战项目资源平台";
  // metadataBase 决定相对 URL（如 OG 图）如何解析；不设会回落到 localhost，
  // 导致分享卡片图片指向本机地址而失效。
  const siteUrl = getSiteUrl();
  const googleVer = (s.seo_google_verification || "").trim();
  const baiduVer = (s.seo_baidu_verification || "").trim();
  const bingVer = (s.seo_bing_verification || "").trim();
  const verificationOther: Record<string, string> = {};
  if (baiduVer) verificationOther["baidu-site-verification"] = baiduVer;
  if (bingVer) verificationOther["msvalidate.01"] = bingVer;

  return {
    metadataBase: new URL(siteUrl),
    title: `${name} - ${tagline}`,
    description: tagline,
    ...(googleVer || Object.keys(verificationOther).length > 0
      ? {
          verification: {
            ...(googleVer ? { google: googleVer } : {}),
            ...(Object.keys(verificationOther).length > 0
              ? { other: verificationOther }
              : {}),
          },
        }
      : {}),
    openGraph: {
      title: `${name} - ${tagline}`,
      description: tagline,
      siteName: name,
      type: "website",
    },
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const s = getSettings();
  const siteUrl = getSiteUrl();

  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={`${inter.variable} ${notoSerif.variable}`}
    >
      <head>
        {/* 首屏渲染前同步应用深浅色，避免闪白 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="flex min-h-screen flex-col antialiased">
        {/* 站点级结构化数据 */}
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: s.site_name,
            description: s.site_tagline,
            ...(siteUrl ? { url: siteUrl } : {}),
          }}
        />
        <SiteChrome
          announcement={
            <AnnouncementBar
              enabled={s.announcement_enabled === "true"}
              text={s.announcement_text || ""}
              link={s.announcement_link || ""}
            />
          }
          header={<Header />}
          footer={<Footer />}
          floating={
            <FloatingContact
              enabled={s.floating_contact_enabled !== "false"}
              wechatQr={s.wechat_qr}
              groupQr={s.group_qr}
              contactText={s.contact_text}
            />
          }
          maintenance={{
            enabled: s.maintenance_enabled === "true",
            message: s.maintenance_message || "",
            siteName: s.site_name || "青戈技术小栈",
          }}
        >
          {children}
        </SiteChrome>
        <ViewTracker />
        <SiteAnalytics
          gaId={s.analytics_ga_id}
          baiduId={s.analytics_baidu_id}
          umamiUrl={s.analytics_umami_url}
          umamiId={s.analytics_umami_id}
        />
      </body>
    </html>
  );
}