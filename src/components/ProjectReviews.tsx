"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type ReviewItem = {
  id: number;
  rating: number;
  content: string;
  author_name: string;
  created_at: string;
  admin_reply?: string | null;
  admin_reply_at?: string | null;
};

export type MyReview = {
  rating: number;
  content: string;
  status: string;
};

export default function ProjectReviews({
  projectId,
  reviews,
  canReview,
  totalCount,
  avgRating,
  myReview,
}: {
  projectId: string;
  reviews: ReviewItem[];
  canReview: boolean;
  totalCount?: number;
  avgRating?: number | null;
  myReview?: MyReview | null;
}) {
  const router = useRouter();
  const [rating, setRating] = useState(myReview?.rating ?? 5);
  const [content, setContent] = useState(myReview?.content ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const count = totalCount ?? reviews.length;
  const avg =
    avgRating !== undefined
      ? avgRating !== null && count > 0
        ? avgRating.toFixed(1)
        : null
      : reviews.length > 0
        ? (
            reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length
          ).toFixed(1)
        : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/user/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, rating, content }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg(data.message || "评价已发布");
        router.refresh();
      } else {
        setErr(data.error || "发布失败");
      }
    } catch {
      setErr("网络错误，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (count === 0 && reviews.length === 0 && !canReview) {
    return null;
  }

  return (
    <section
      id="reviews"
      className="mt-12 scroll-mt-20 rounded-2xl border border-line bg-surface p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-ink">
          ⭐ 已购买家评价
        </h2>
        {avg && (
          <div className="flex items-center gap-1.5 text-sm">
            <span className="font-bold text-amber-500">★ {avg}</span>
            <span className="text-xs text-muted">（{count} 条已验证评价）</span>
          </div>
        )}
      </div>

      {canReview &&
        (myReview?.status === "hidden" ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
            你此前发表的评价已被管理员隐藏，暂无法修改或重新发布。如有疑问请联系客服。
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="mt-4 rounded-xl border border-line bg-bg p-4"
          >
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-medium text-ink">为该项目评分：</span>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    aria-label={`${n} 星`}
                    className={`text-lg leading-none transition-transform hover:scale-110 ${
                      n <= rating ? "text-amber-500" : "text-line-strong"
                    }`}
                  >
                    ★
                  </button>
                ))}
              </div>
              <span className="text-muted">（仅已兑换用户可见，重复提交将更新你的评价）</span>
            </div>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={2}
              required
              minLength={4}
              maxLength={500}
              placeholder="分享一下源码是否顺利跑起来、文档是否清晰、给其他同学参考..."
              className="mt-3 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            />
            {err && <div className="mt-2 text-xs text-red-600">{err}</div>}
            {msg && <div className="mt-2 text-xs text-success">{msg}</div>}
            <button
              type="submit"
              disabled={busy}
              className="mt-2.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? "提交中..." : myReview ? "修改我的评价" : "发布真实评价"}
            </button>
          </form>
        ))}

      {reviews.length > 0 && (
        <div className="mt-4 space-y-3">
          {reviews.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-line bg-bg/60 p-3.5 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-ink">{r.author_name}</span>
                  <span className="rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
                    已购认证
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-500">
                    {"★".repeat(r.rating)}
                    {"☆".repeat(Math.max(0, 5 - r.rating))}
                  </span>
                  <span className="text-muted">{r.created_at.slice(0, 10)}</span>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-soft">
                {r.content}
              </p>
              {r.admin_reply && (
                <div className="mt-2.5 rounded-lg border border-primary/20 bg-primary-soft/40 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-primary">站长官方回复</span>
                    {r.admin_reply_at && (
                      <span className="text-muted">{r.admin_reply_at.slice(0, 10)}</span>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-line leading-relaxed text-ink-soft">
                    {r.admin_reply}
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
