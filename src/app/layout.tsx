import type { Metadata } from "next";
import { Inter, Noto_Serif_SC } from "next/font/google";
import "./globals.css";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ViewTracker from "@/components/ViewTracker";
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
  return {
    metadataBase: new URL(siteUrl),
    title: `${name} - ${tagline}`,
    description: tagline,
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
    <html lang="zh-CN" className={`${inter.variable} ${notoSerif.variable}`}>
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
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
        <ViewTracker />
      </body>
    </html>
  );
}