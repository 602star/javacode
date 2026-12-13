"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function FavoriteButton({
  projectId,
  initialFavorited,
  loggedIn,
}: {
  projectId: string;
  initialFavorited: boolean;
  loggedIn: boolean;
}) {
  const router = useRouter();
  const [favorited, setFavorited] = useState(initialFavorited);
  const [busy, setBusy] = useState(false);

  async function handleToggle() {
    if (!loggedIn) {
      router.push("/login");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/user/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFavorited(Boolean(data.favorited));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={busy}
      className={`block w-full rounded-xl border px-6 py-3 text-center text-sm font-semibold transition-colors disabled:opacity-60 ${
        favorited
          ? "border-primary/40 bg-primary-soft text-primary"
          : "border-line bg-surface text-ink hover:border-primary hover:text-primary"
      }`}
    >
      {favorited ? "★ 已收藏（取消收藏）" : "☆ 收藏项目"}
    </button>
  );
}
