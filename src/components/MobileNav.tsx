"use client";

import { useState } from "react";
import Link from "next/link";
import LogoutButton from "@/components/LogoutButton";
import LoginLink from "@/components/LoginLink";

export default function MobileNav({
  items,
  loggedIn = false,
  userLabel,
}: {
  items: Array<{ label: string; href: string }>;
  loggedIn?: boolean;
  userLabel?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "关闭菜单" : "打开菜单"}
        aria-expanded={open}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-soft transition-colors hover:border-primary hover:text-primary"
      >
        {open ? "✕" : "☰"}
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-16 z-50 border-b border-line bg-surface px-4 py-3 shadow-lg">
          <nav className="flex flex-col gap-1">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-soft transition-colors hover:bg-primary-soft hover:text-primary"
              >
                {item.label}
              </Link>
            ))}

            <div className="my-1.5 border-t border-line" />

            {loggedIn ? (
              <>
                {userLabel && (
                  <div className="px-3 py-1 text-xs text-muted truncate">
                    已登录：{userLabel}
                  </div>
                )}
                <Link
                  href="/account"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary-soft"
                >
                  我的兑换
                </Link>
                <div className="px-3 py-1.5">
                  <LogoutButton className="text-sm text-muted hover:text-red-600 disabled:opacity-50" />
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 pt-1">
                <LoginLink
                  target="/login"
                  onClick={() => setOpen(false)}
                  className="flex-1 rounded-lg border border-line px-3 py-2 text-center text-sm font-medium text-ink hover:border-primary hover:text-primary"
                >
                  登录
                </LoginLink>
                <LoginLink
                  target="/register"
                  onClick={() => setOpen(false)}
                  className="flex-1 rounded-lg bg-primary px-3 py-2 text-center text-sm font-semibold text-white hover:bg-primary-hover"
                >
                  注册
                </LoginLink>
              </div>
            )}
          </nav>
        </div>
      )}
    </div>
  );
}
