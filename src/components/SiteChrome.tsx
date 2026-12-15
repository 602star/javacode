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
  children,
}: {
  announcement: React.ReactNode;
  header: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  if (pathname?.startsWith("/admin")) {
    return <>{children}</>;
  }

  return (
    <>
      {announcement}
      {header}
      <main className="flex-1">{children}</main>
      {footer}
    </>
  );
}
