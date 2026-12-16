"use client";

import { useState } from "react";
import Link from "next/link";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";

type ReviewRow = {
  id: number;
  project_id: string;
  project_title: string | null;
  user_id: number;
  user_email: string | null;
  grant_id: number;
  rating: number;
  content: string;
  author_name: string;
  status: "published" | "hidden";
  admin_reply: string | null;
  admin_reply_at: string | null;
  created_at: string;
};

type Summary = {
  total: number;
  published: number;
  hidden: number;
  replied: number;
  avg_rating: number | null;
};

const PAGE_SIZE = 20;

export default function ReviewsManager() {
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    published: 0,
    hidden: 0,
    replied: 0,
    avg_rating: null,
  });
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [ratingFilter, setRatingFilter] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);

  const [replyTarget, setReplyTarget] = useState<ReviewRow | null>(null);
  const [replyText, setReplyText] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const { loading, refresh } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (ratingFilter) params.set("rating", ratingFilter);
      if (projectFilter) params.set("projectId", projectFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (q) params.set("q", q);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/reviews?${params.toString()}`);
      return await res.json();
    },
    [statusFilter, ratingFilter, projectFilter, from, to, q, page],
    (data: {
      reviews?: ReviewRow[];
      total?: number;
      summary?: Summary;
      projects?: Array<{ id: string; title: string }>;
    }) => {
      setReviews(data.reviews || []);
      setTotal(data.total || 0);
      if (data.summary) setSummary(data.summary);
      if (data.projects) setProjects(data.projects);
    }
  );

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  async function toggleStatus(r: ReviewRow) {
    const next = r.status === "published" ? "hidden" : "published";
    const res = await fetch(`/api/admin/reviews/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    if (res.ok) {
      setNotice({
        ok: true,
        text: `评价 #${r.id} 已${next === "hidden" ? "隐藏（前台不可见）" : "恢复展示"}`,
      });
      refresh();
    } else {
      setNotice({ ok: false, text: "更新状态失败" });
    }
  }

  async function saveReply() {
    if (!replyTarget) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/reviews/${replyTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminReply: replyText }),
      });
      if (res.ok) {
        setNotice({
          ok: true,
          text: replyText.trim()
            ? `已保存评价 #${replyTarget.id} 的官方回复，前台项目页已同步展示`
            : `已清空评价 #${replyTarget.id} 的官方回复`,
        });
        setReplyTarget(null);
        refresh();
      } else {
        setNotice({ ok: false, text: "保存官方回复失败" });
      }
    } finally {
      setSaving(false);
    }
  }

  async function removeReview(r: ReviewRow) {
    if (!confirm(`确定永久删除评价 #${r.id}（${r.author_name}）？`)) return;
    const res = await fetch(`/api/admin/reviews/${r.id}`, { method: "DELETE" });
    if (res.ok) {
      setNotice({ ok: true, text: `已删除评价 #${r.id}` });
      refresh();
    }
  }

  return (
    <div>
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">
          买家评价管理
        </h1>
        <p className="mt-1 text-sm text-muted">
          审核已购用户真实评价、隐藏恶意灌水内容，或发表站长官方回复（前台项目详情页同步展示）
        </p>
      </div>

      {/* 统计卡 */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setStatusFilter("");
            setPage(1);
          }}
          className={`rounded-xl border px-4 py-3 text-left transition-colors ${
            statusFilter === ""
              ? "border-primary bg-primary-soft/50"
              : "border-line bg-surface hover:border-primary/50"
          }`}
        >
          <div className="text-xs text-muted">全部评价</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink">{summary.total}</span>
            {summary.avg_rating !== null && (
              <span className="text-xs font-medium text-amber-500">
                均分 ★ {summary.avg_rating}
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("published");
            setPage(1);
          }}
          className={`rounded-xl border px-4 py-3 text-left transition-colors ${
            statusFilter === "published"
              ? "border-primary bg-primary-soft/50"
              : "border-line bg-surface hover:border-primary/50"
          }`}
        >
          <div className="text-xs text-muted">公开展示</div>
          <div className="mt-1 text-2xl font-bold text-success">
            {summary.published}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("hidden");
            setPage(1);
          }}
          className={`rounded-xl border px-4 py-3 text-left transition-colors ${
            statusFilter === "hidden"
              ? "border-primary bg-primary-soft/50"
              : "border-line bg-surface hover:border-primary/50"
          }`}
        >
          <div className="text-xs text-muted">已隐藏</div>
          <div className="mt-1 text-2xl font-bold text-muted">
            {summary.hidden}
          </div>
        </button>

        <div className="rounded-xl border border-line bg-surface px-4 py-3">
          <div className="text-xs text-muted">已官方回复</div>
          <div className="mt-1 text-2xl font-bold text-primary">
            {summary.replied}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`mt-4 rounded-xl border px-4 py-2.5 text-sm ${
            notice.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 筛选栏 */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <select
          value={ratingFilter}
          onChange={(e) => {
            setRatingFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="">全部星级</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={String(n)}>
              {"★".repeat(n)} ({n} 星)
            </option>
          ))}
        </select>

        <select
          value={projectFilter}
          onChange={(e) => {
            setProjectFilter(e.target.value);
            setPage(1);
          }}
          className="max-w-[220px] rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="">全部项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(searchInput.trim());
            setPage(1);
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜评价内容 / 昵称 / 邮箱..."
            className="w-52 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-primary"
          />
          <button
            type="submit"
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
          >
            搜索
          </button>
          {(ratingFilter || projectFilter || from || to || q) && (
            <button
              type="button"
              onClick={() => {
                setRatingFilter("");
                setProjectFilter("");
                setFrom("");
                setTo("");
                setSearchInput("");
                setQ("");
                setPage(1);
              }}
              className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-ink"
            >
              重置筛选
            </button>
          )}
        </form>
      </div>

      <div className="mt-2.5">
        <DateRangeFilter
          label="评价时间："
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
            setPage(1);
          }}
        />
      </div>

      {/* 评价列表 */}
      <div className="mt-4 space-y-3">
        {loading ? (
          <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
            加载中...
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
            暂无符合条件的评价
          </div>
        ) : (
          reviews.map((r) => (
            <div
              key={r.id}
              className={`rounded-2xl border bg-surface p-4 ${
                r.status === "hidden"
                  ? "border-dashed border-line opacity-75"
                  : "border-line"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-muted">#{r.id}</span>
                    <span className="text-amber-500">
                      {"★".repeat(r.rating)}
                      {"☆".repeat(Math.max(0, 5 - r.rating))}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 font-medium ${
                        r.status === "published"
                          ? "bg-success/10 text-success"
                          : "bg-line text-muted"
                      }`}
                    >
                      {r.status === "published" ? "展示中" : "已隐藏"}
                    </span>
                    <Link
                      href={`/project/${r.project_id}#reviews`}
                      target="_blank"
                      className="font-medium text-ink hover:text-primary hover:underline"
                    >
                      {r.project_title || r.project_id}
                    </Link>
                    <span className="text-muted">·</span>
                    <Link
                      href={`/admin/users/${r.user_id}`}
                      className="text-primary hover:underline"
                    >
                      {r.author_name}
                      {r.user_email ? ` (${r.user_email})` : ""}
                    </Link>
                    <span className="text-muted">· {r.created_at}</span>
                  </div>

                  <p className="whitespace-pre-wrap text-sm text-ink">
                    {r.content}
                  </p>

                  {r.admin_reply && (
                    <div className="rounded-xl border border-primary/20 bg-primary-soft/40 px-3 py-2 text-xs text-ink-soft">
                      <span className="font-semibold text-primary">站长官方回复：</span>
                      {r.admin_reply}
                      {r.admin_reply_at && (
                        <span className="ml-2 text-muted">（{r.admin_reply_at}）</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTarget(r);
                      setReplyText(r.admin_reply || "");
                    }}
                    className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
                  >
                    {r.admin_reply ? "修改回复" : "官方回复"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStatus(r)}
                    className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink-soft hover:border-primary hover:text-primary"
                  >
                    {r.status === "published" ? "隐藏" : "恢复展示"}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeReview(r)}
                    className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:border-red-300 hover:text-red-600"
                  >
                    删除
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs text-muted">
          <span>
            共 {total} 条，第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-line px-3 py-1 hover:border-primary disabled:opacity-40"
            >
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-line px-3 py-1 hover:border-primary disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      )}

      {/* 官方回复弹窗 */}
      {replyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => !saving && setReplyTarget(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">
                官方回复评价 #{replyTarget.id}
              </h2>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="text-sm text-muted hover:text-ink"
              >
                ✕
              </button>
            </div>
            <div className="mt-3 rounded-xl bg-bg p-3 text-xs text-ink-soft">
              <div className="font-medium text-ink">
                {replyTarget.author_name} · {"★".repeat(replyTarget.rating)}
              </div>
              <p className="mt-1 whitespace-pre-wrap">{replyTarget.content}</p>
            </div>
            <div className="mt-4">
              <label className="block text-xs font-medium text-ink">
                官方回复内容（留空保存可撤销回复）
              </label>
              <textarea
                rows={4}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="感谢你的认可！后续版本更新会第一时间同步到交付区，祝答辩顺利！"
                className="mt-1.5 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setReplyTarget(null)}
                className="rounded-lg border border-line px-3.5 py-2 text-xs text-ink-soft hover:text-ink"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={saveReply}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
              >
                {saving ? "保存中..." : "保存回复"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
