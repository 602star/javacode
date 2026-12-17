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
  const [error, setError] = useState("");

  async function handleToggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!loggedIn) {
      router.push(`/login?next=${encodeURIComponent(`/project/${projectId}`)}`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/user/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (res.status === 401) {
        router.push(`/login?next=${encodeURIComponent(`/project/${projectId}`)}`);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFavorited(Boolean(data.favorited));
        if (compact) router.refresh();
      } else {
        setError(data.error || "收藏操作失败，请稍后重试");
      }
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <div className="inline-flex flex-col items-end">
        <button
          type="button"
          onClick={handleToggle}
          disabled={busy}
          className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-50"
        >
          {busy ? "处理中..." : "取消收藏"}
        </button>
        {error && <span className="mt-1 text-[10px] text-red-600">{error}</span>}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleToggle}
        disabled={busy}
        title={!loggedIn ? "登录后收藏" : favorited ? "点击取消收藏" : "收藏该项目"}
        aria-label={!loggedIn ? "登录后收藏" : favorited ? "取消收藏" : "收藏项目"}
        className={`block w-full rounded-xl border px-3 py-2.5 text-center text-xs font-semibold transition-colors disabled:opacity-60 sm:px-6 sm:py-3 sm:text-sm ${
          favorited
            ? "border-primary/40 bg-primary-soft text-primary"
            : "border-line bg-surface text-ink hover:border-primary hover:text-primary"
        }`}
      >
        {favorited
          ? "★ 已收藏（取消收藏）"
          : loggedIn
            ? "☆ 收藏项目"
            : "☆ 登录后收藏"}
      </button>
      {error && (
        <p className="mt-1 text-center text-xs text-red-600">{error}</p>
      )}
    </div>
  );
}
