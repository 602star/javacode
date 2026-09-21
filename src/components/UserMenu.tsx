"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Me = { id: number; email: string; nickname: string | null } | null;

export default function UserMenu() {
  const router = useRouter();
  const [me, setMe] = useState<Me>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/user/me")
      .then((r) => r.json())
      .then((d) => {
        if (alive) {
          setMe(d.user ?? null);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function logout() {
    await fetch("/api/user/logout", { method: "POST" });
    setMe(null);
    router.push("/");
    router.refresh();
  }

  if (!loaded) {
    return (
      <span className="hidden h-9 w-20 animate-pulse rounded-lg bg-line sm:block" />
    );
  }

  if (!me) {
    return (
      <Link
        href="/login"
        className="hidden rounded-lg px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:text-primary sm:block"
      >
        登录
      </Link>
    );
  }

  return (
    <div className="hidden items-center gap-1 sm:flex">
      <Link
        href="/account"
        className="rounded-lg px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:text-primary"
        title={me.nickname ? `${me.nickname} · ${me.email}` : me.email}
      >
        我的兑换
      </Link>
      <button
        onClick={logout}
        className="rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:text-red-600"
      >
        退出
      </button>
    </div>
  );
}
