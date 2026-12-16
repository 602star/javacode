"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function FavoriteButton({
  projectId,
  initialFavorited,
  loggedIn,
  compact = false,
}: {
  projectId: string;
  initialFavorited: boolean;
  loggedIn: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [favorited, setFavorited] = useState(initialFavorited);
  const [busy, setBusy] = useState(false);

  async function handleToggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!loggedIn) {
      router.push(`/login?next=${encodeURIComponent(`/project/${projectId}`)}`);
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
        if (compact) router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleToggle}
        disabled={busy}
        className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-50"
      >
        {busy ? "处理中..." : "取消收藏"}
      </button>
    );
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
