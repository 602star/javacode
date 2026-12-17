"use client";

import { useState } from "react";
import Link from "next/link";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";
import AdminPagination from "@/components/admin/AdminPagination";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import {
  readUrlInt,
  readUrlParam,
  useSyncUrlParams,
} from "@/lib/use-admin-url-sync";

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

export default function ReviewsManager() {
  const { toast, confirmDialog } = useAdminFeedback();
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
  const [statusFilter, setStatusFilter] = useState(() => readUrlParam("status"));
  const [ratingFilter, setRatingFilter] = useState(() => readUrlParam("rating"));
  const [projectFilter, setProjectFilter] = useState(() => readUrlParam("projectId"));
  const [from, setFrom] = useState(() => readUrlParam("from"));
  const [to, setTo] = useState(() => readUrlParam("to"));
  const [q, setQ] = useState(() => readUrlParam("q"));
  const [searchInput, setSearchInput] = useState(() => readUrlParam("q"));
  const [page, setPage] = useState(() => readUrlInt("page", 1));
  const [pageSize, setPageSize] = useState(() => readUrlInt("pageSize", 20));
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [replyTarget, setReplyTarget] = useState<ReviewRow | null>(null);
  const [replyText, setReplyText] = useState("");
  const [saving, setSaving] = useState(false);

  useSyncUrlParams({
    status: statusFilter,
    rating: ratingFilter,
    projectId: projectFilter,
    from,
    to,
    q,
    page,
    pageSize,
  });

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
      params.set("pageSize", String(pageSize));
      const res = await fetch(`/api/admin/reviews?${params.toString()}`);
      return await res.json();
    },
    [statusFilter, ratingFilter, projectFilter, from, to, q, page, pageSize],
    (data: {
      reviews?: ReviewRow[];
      total?: number;
      summary?: Summary;
      projects?: Array<{ id: string; title: string }>;
    }) => {
      setReviews(data.reviews || []);
      setTotal(data.total || 0);
      setSelectedIds([]);
      if (data.summary) setSummary(data.summary);
      if (data.projects) setProjects(data.projects);
    }
  );

  const exportParams = new URLSearchParams({ export: "csv" });
  if (statusFilter) exportParams.set("status", statusFilter);
  if (ratingFilter) exportParams.set("rating", ratingFilter);
  if (projectFilter) exportParams.set("projectId", projectFilter);
  if (from) exportParams.set("from", from);
  if (to) exportParams.set("to", to);
  if (q) exportParams.set("q", q);

  function toggleSelect(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function bulkAction(action: "hide" | "publish" | "delete") {
    if (selectedIds.length === 0) return;
    const label =
      action === "hide" ? "隐藏" : action === "publish" ? "恢复展示" : "永久删除";
    const ok = await confirmDialog({
      title: `批量${label}评价`,
      message: `确定对已勾选的 ${selectedIds.length} 条评价执行「${label}」？`,
      danger: action === "delete",
      confirmText: label,
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, action }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(`已批量${label} ${d.updated ?? selectedIds.length} 条评价`);
        setSelectedIds([]);
        refresh();
      } else {
        toast(d.error || "批量操作失败", "error");
      }
    } finally {
      setBulkBusy(false);
    }
  }

  async function toggleStatus(r: ReviewRow) {
    const next = r.status === "published" ? "hidden" : "published";
    const res = await fetch(`/api/admin/reviews/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(`评价 #${r.id} 已${next === "hidden" ? "隐藏（前台不可见）" : "恢复展示"}`);
      refresh();
    } else {
      toast(d.error || "更新状态失败", "error");
    }
  }

  async function saveReply() {
    if (!replyTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/reviews/${replyTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminReply: replyText }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(
          replyText.trim()
            ? `已保存评价 #${replyTarget.id} 的官方回复`
            : `已清空评价 #${replyTarget.id} 的官方回复`
        );
        setReplyTarget(null);
        refresh();
      } else {
        toast(d.error || "保存官方回复失败", "error");
      }
    } finally {
      setSaving(false);
    }
  }

  async function removeReview(r: ReviewRow) {
    const ok = await confirmDialog({
      title: "删除买家评价",
      message: `确定永久删除评价 #${r.id}（${r.author_name}）？`,
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/reviews/${r.id}`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(`已删除评价 #${r.id}`);
      refresh();
    } else {
      toast(d.error || "删除失败", "error");
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            买家评价管理
          </h1>
          <p className="mt-1 text-sm text-muted">
            审核已购用户真实评价、隐藏恶意灌水内容，或发表站长官方回复（前台项目详情页同步展示）
          </p>
        </div>
        <a
          href={`/api/admin/reviews?${exportParams.toString()}`}
          className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
        >
          ⬇ 导出 CSV
        </a>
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

      {/* 批量操作条 */}
      {reviews.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <label className="flex cursor-pointer items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              checked={
                reviews.length > 0 &&
                reviews.every((r) => selectedIds.includes(r.id))
              }
              onChange={(e) =>
                setSelectedIds(e.target.checked ? reviews.map((r) => r.id) : [])
              }
            />
            全选本页
          </label>
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/50 px-3 py-1.5">
              <span className="font-medium text-ink">
                已选 {selectedIds.length} 条
              </span>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => bulkAction("hide")}
                className="rounded-md border border-line bg-surface px-2.5 py-1 text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
              >
                批量隐藏
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => bulkAction("publish")}
                className="rounded-md bg-primary px-2.5 py-1 font-medium text-white hover:bg-primary/90 disabled:opacity-40"
              >
                批量恢复展示
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => bulkAction("delete")}
                className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-red-600 hover:bg-red-100 disabled:opacity-40"
              >
                批量删除
              </button>
            </div>
          )}
        </div>
      )}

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
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(r.id)}
                      onChange={() => toggleSelect(r.id)}
                      aria-label={`选择评价 #${r.id}`}
                    />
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
      <AdminPagination
        page={page}
        total={total}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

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
