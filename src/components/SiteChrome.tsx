"use client";

import { usePathname } from "next/navigation";

/**
 * 前台外壳包装器：在 /admin 后台路由下隐藏前台公告栏、导航栏与页脚，
 * 避免后台出现双 Header 与「前台登录」按钮的视觉割裂。
 */
export default function SiteChrome({
  announcement,
  header,
  footer,
  floating,
  maintenance,
  children,
}: {
  announcement: React.ReactNode;
  header: React.ReactNode;
  footer: React.ReactNode;
  floating?: React.ReactNode;
  maintenance?: { enabled: boolean; message: string; siteName: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  if (pathname?.startsWith("/admin")) {
    return <>{children}</>;
  }

  if (maintenance?.enabled) {
    return (
      <main className="flex min-h-screen flex-1 items-center justify-center bg-bg px-4 py-16">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
          <div className="text-4xl">🛠️</div>
          <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
            {maintenance.siteName} · 维护中
          </h1>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-soft">
            {maintenance.message || "系统正在升级维护中，请稍后再访问。"}
          </p>
        </div>
      </main>
    );
  }

  return (
    <>
      {announcement}
      {header}
      <main className="flex-1">{children}</main>
      {footer}
      {floating}
    </>
  );
}
