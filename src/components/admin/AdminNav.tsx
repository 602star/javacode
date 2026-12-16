"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import AdminQuickSearch from "@/components/admin/AdminQuickSearch";

const NAV = [
  { href: "/admin", label: "仪表盘", icon: "📊" },
  { href: "/admin/projects", label: "项目管理", icon: "📦", operatorOnly: true },
  { href: "/admin/resources", label: "交付资源库", icon: "🗂️", operatorOnly: true },
  { href: "/admin/taxonomy", label: "分类与标签", icon: "🏷️", operatorOnly: true },
  { href: "/admin/redeem-codes", label: "兑换码", icon: "🎟️", operatorOnly: true },
  { href: "/admin/finance", label: "财务对账", icon: "💰", operatorOnly: true },
  { href: "/admin/records", label: "兑换记录", icon: "📋" },
  { href: "/admin/grants", label: "交付凭证", icon: "🔑" },
  { href: "/admin/issues", label: "售后工单", icon: "🛠️" },
  { href: "/admin/reviews", label: "评价管理", icon: "⭐" },
  { href: "/admin/downloads", label: "下载记录", icon: "⬇️" },
  { href: "/admin/users", label: "用户管理", icon: "👥" },
  { href: "/admin/emails", label: "邮件发件箱", icon: "✉️" },
  // —— 以下仅超管可见 ——
  { href: "/admin/system", label: "运行监控", icon: "🖥️", superOnly: true },
  { href: "/admin/analytics", label: "访问分析", icon: "📈", superOnly: true },
  { href: "/admin/alerts", label: "告警中心", icon: "🔔", superOnly: true },
  { href: "/admin/logs", label: "日志管理", icon: "🧾", superOnly: true },
  { href: "/admin/updates", label: "系统更新", icon: "🚀", superOnly: true },
  { href: "/admin/settings", label: "站点设置", icon: "⚙️", superOnly: true },
  { href: "/admin/admins", label: "管理员", icon: "👤", superOnly: true },
];

export default function AdminNav({
  username,
  role = "admin",
  siteName = "管理后台",
  logoText = "青",
  pendingRenewals = 0,
  pendingIssues = 0,
}: {
  username: string;
  role?: "super" | "admin" | "support";
  siteName?: string;
  logoText?: string;
  pendingRenewals?: number;
  pendingIssues?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // 超管能看到全部菜单；普通管理员隐藏超管入口；售后客服仅看售后相关菜单
  const items = NAV.filter((i) => {
    if (i.superOnly && role !== "super") return false;
    if (i.operatorOnly && role === "support") return false;
    return true;
  });

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-white">
            {logoText}
          </span>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-ink">管理后台</div>
            <div className="text-xs text-muted">
              {username} ·{" "}
              {role === "super"
                ? "超级管理员"
                : role === "support"
                  ? "售后客服"
                  : "管理员"}
            </div>
            <div className="text-xs text-muted">{siteName}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="关闭菜单"
          className="rounded-lg p-1.5 text-muted hover:bg-bg hover:text-ink lg:hidden"
        >
          ✕
        </button>
      </div>

      <AdminQuickSearch />

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {items.map((item) => {
          const active =
            item.href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setDrawerOpen(false)}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-primary-soft text-primary"
                  : "text-ink-soft hover:bg-bg hover:text-ink"
              }`}
            >
              <span>{item.icon}</span>
              <span className="flex-1">{item.label}</span>
              {item.href === "/admin/grants" && pendingRenewals > 0 && (
                <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {pendingRenewals > 99 ? "99+" : pendingRenewals}
                </span>
              )}
              {item.href === "/admin/issues" && pendingIssues > 0 && (
                <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {pendingIssues > 99 ? "99+" : pendingIssues}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-line p-3">
        <div className="mb-1 flex items-center justify-between gap-1">
          <Link
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-1 items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-soft transition-colors hover:bg-bg hover:text-ink"
          >
            <span>🏠</span>
            查看前台
          </Link>
          <ThemeToggle />
        </div>
        <button
          onClick={logout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-soft transition-colors hover:bg-bg hover:text-red-600"
        >
          <span>🚪</span>
          退出登录
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* 移动端顶栏 */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-white">
            {logoText}
          </span>
          <span className="text-sm font-semibold text-ink">
            管理后台 · {siteName}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="打开后台菜单"
          className="rounded-lg border border-line bg-bg px-3 py-1.5 text-sm font-medium text-ink"
        >
          ☰ 菜单
        </button>
      </div>

      {/* 桌面端固定侧边栏 */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        {sidebarContent}
      </aside>

      {/* 移动端抽屉 */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/50 lg:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="flex h-full w-64 max-w-[80vw] flex-col bg-surface shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
