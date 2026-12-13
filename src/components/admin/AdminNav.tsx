"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const NAV = [
  { href: "/admin", label: "仪表盘", icon: "📊" },
  { href: "/admin/projects", label: "项目管理", icon: "📦" },
  { href: "/admin/taxonomy", label: "分类与标签", icon: "🏷️" },
  { href: "/admin/redeem-codes", label: "兑换码", icon: "🎟️" },
  { href: "/admin/records", label: "兑换记录", icon: "📋" },
  { href: "/admin/grants", label: "交付凭证", icon: "🔑" },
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
}: {
  username: string;
  role?: "super" | "admin";
  siteName?: string;
  logoText?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // 超管能看到全部菜单；普通管理员隐藏敏感入口
  const items = NAV.filter((i) => !i.superOnly || role === "super");

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-surface">
      <div className="flex items-center gap-2.5 border-b border-line px-5 py-4">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-white">
          {logoText}
        </span>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-ink">管理后台</div>
          <div className="text-xs text-muted">
            {username} · {role === "super" ? "超级管理员" : "管理员"}
          </div>
          <div className="text-xs text-muted">{siteName}</div>
        </div>
      </div>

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
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-primary-soft text-primary"
                  : "text-ink-soft hover:bg-bg hover:text-ink"
              }`}
            >
              <span>{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-line p-3">
        <Link
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          className="mb-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-soft transition-colors hover:bg-bg hover:text-ink"
        >
          <span>🏠</span>
          查看前台
        </Link>
        <button
          onClick={logout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-soft transition-colors hover:bg-bg hover:text-red-600"
        >
          <span>🚪</span>
          退出登录
        </button>
      </div>
    </aside>
  );
}
