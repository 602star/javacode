import Link from "next/link";
import Image from "next/image";
import UserMenu from "@/components/UserMenu";
import MobileNav from "@/components/MobileNav";
import ThemeToggle from "@/components/ThemeToggle";
import { getSettings } from "@/lib/settings";
import { getUserSession } from "@/lib/user-auth";

const DESKTOP_NAV = [
  { label: "精选项目", href: "/#projects" },
  { label: "定制服务", href: "/#custom" },
];

const MOBILE_NAV = [
  { label: "精选项目", href: "/#projects" },
  { label: "定制服务", href: "/#custom" },
  { label: "兑换项目", href: "/redeem" },
];

export default async function Header() {
  const s = getSettings();
  const user = await getUserSession();

  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-bg/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2.5">
          <Image
            src="/logo.png"
            alt={s.site_name}
            width={36}
            height={36}
            className="h-9 w-9 rounded-lg shadow-sm"
            priority
          />
          <span className="font-display text-lg font-semibold text-ink">
            {s.site_name}
          </span>
        </Link>

        {/* 导航 */}
        <nav className="hidden items-center gap-1 md:flex">
          {DESKTOP_NAV.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="rounded-lg px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:bg-primary-soft hover:text-primary"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* 右侧按钮 */}
        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <UserMenu />
          <Link
            href="/redeem"
            className="hidden rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover sm:inline-block"
          >
            兑换项目
          </Link>
          <MobileNav
            items={MOBILE_NAV}
            loggedIn={Boolean(user)}
            userLabel={user ? user.nickname || user.email : undefined}
          />
        </div>
      </div>
    </header>
  );
}
