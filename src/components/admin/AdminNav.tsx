"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import AdminQuickSearch from "@/components/admin/AdminQuickSearch";

type NavItem = {
  href: string;
  label: string;
  icon: string;
  operatorOnly?: boolean;
  superOnly?: boolean;
};

type NavGroup = {
  key: string;
  title: string;
  items: NavItem[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    key: "overview",
    title: "",
    items: [{ href: "/admin", label: "仪表盘", icon: "📊" }],
  },
  {
    key: "catalog",
    title: "商品与内容",
    items: [
      { href: "/admin/projects", label: "项目管理", icon: "📦", operatorOnly: true },
      { href: "/admin/bundles", label: "套餐合集", icon: "🎁", operatorOnly: true },
      { href: "/admin/resources", label: "交付资源库", icon: "🗂️", operatorOnly: true },
      { href: "/admin/taxonomy", label: "分类与标签", icon: "🏷️", operatorOnly: true },
    ],
  },
  {
    key: "commerce",
    title: "交易与交付",
    items: [
      { href: "/admin/redeem-codes", label: "兑换码", icon: "🎟️", operatorOnly: true },
      { href: "/admin/finance", label: "财务对账", icon: "💰", operatorOnly: true },
      { href: "/admin/records", label: "兑换记录", icon: "📋" },
      { href: "/admin/grants", label: "交付凭证", icon: "🔑" },
      { href: "/admin/downloads", label: "下载记录", icon: "⬇️" },
    ],
  },
  {
    key: "service",
    title: "售后与客户",
    items: [
      { href: "/admin/issues", label: "售后工单", icon: "🛠️" },
      { href: "/admin/reviews", label: "评价管理", icon: "⭐" },
      { href: "/admin/users", label: "用户管理", icon: "👥" },
      { href: "/admin/emails", label: "邮件中心", icon: "✉️" },
    ],
  },
  {
    key: "system",
    title: "运维与系统",
    items: [
      { href: "/admin/system", label: "运行监控", icon: "🖥️", superOnly: true },
      { href: "/admin/analytics", label: "访问分析", icon: "📈", superOnly: true },
      { href: "/admin/alerts", label: "告警中心", icon: "🔔", superOnly: true },
      { href: "/admin/logs", label: "日志管理", icon: "🧾", superOnly: true },
      { href: "/admin/updates", label: "系统更新", icon: "🚀", superOnly: true },
      { href: "/admin/settings", label: "站点设置", icon: "⚙️", superOnly: true },
      { href: "/admin/admins", label: "管理员", icon: "👤", superOnly: true },
    ],
  },
];

export default function AdminNav({
  username,
  role = "admin",
  siteName = "管理后台",
  logoText = "源",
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
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => {
      if (i.superOnly && role !== "super") return false;
      if (i.operatorOnly && role === "support") return false;
      return true;
    }),
  })).filter((g) => g.items.length > 0);

  function toggleGroup(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function badgeForItem(href: string): number {
    if (href === "/admin/grants") return pendingRenewals;
    if (href === "/admin/issues") return pendingIssues;
    return 0;
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Image
            src="/logo.png"
            alt={siteName || logoText}
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg shadow-sm"
          />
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

      <nav className="flex-1 space-y-3 overflow-y-auto p-3">
        {visibleGroups.map((group) => {
          const isCollapsed = Boolean(collapsed[group.key]);
          const groupBadge = group.items.reduce(
            (sum, it) => sum + badgeForItem(it.href),
            0
          );

          return (
            <div key={group.key}>
              {group.title && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="mb-1 flex w-full items-center justify-between px-2.5 py-1 text-[11px] font-semibold tracking-wide text-muted transition-colors hover:text-ink"
                >
                  <span className="flex items-center gap-1.5">
                    <span>{group.title}</span>
                    {isCollapsed && groupBadge > 0 && (
                      <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                        {groupBadge > 99 ? "99+" : groupBadge}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] opacity-70">
                    {isCollapsed ? "▸" : "▾"}
                  </span>
                </button>
              )}

              {!isCollapsed && (
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active =
                      item.href === "/admin"
                        ? pathname === "/admin"
                        : pathname.startsWith(item.href);
                    const badge = badgeForItem(item.href);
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
                        {badge > 0 && (
                          <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                            {badge > 99 ? "99+" : badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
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
          <Image
            src="/logo.png"
            alt={siteName || logoText}
            width={28}
            height={28}
            className="h-7 w-7 rounded-md shadow-sm"
          />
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
