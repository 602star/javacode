"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type GrantRow = {
  id: number;
  token: string;
  project_id: string;
  project_title: string | null;
  user_email: string | null;
  code: string | null;
  source: string;
  created_at: string;
  expires_at: string | null;
  max_downloads: number;
  download_count: number;
  revoked: number;
  last_download_at: string | null;
  status: "active" | "revoked" | "expired" | "exhausted";
};

const PAGE_SIZE = 20;

const STATUS_LABEL: Record<string, string> = {
  active: "有效",
  revoked: "已撤销",
  expired: "已过期",
  exhausted: "次数用尽",
};

const STATUS_CLS: Record<string, string> = {
  active: "bg-success/10 text-success",
  revoked: "bg-red-100 text-red-600",
  expired: "bg-amber-100 text-amber-700",
  exhausted: "bg-amber-100 text-amber-700",
};

export default function GrantsManager() {
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (query) params.set("q", query);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/grants?${params.toString()}`);
      return await res.json();
    },
    [status, query, page],
    (data: { grants?: unknown[]; total?: number }) => {
      setGrants((data.grants as GrantRow[]) || []);
      setTotal(data.total || 0);
    }
  );

  async function act(g: GrantRow, action: string, extra?: object) {
    const label =
      action === "revoke"
        ? "撤销"
        : action === "restore"
          ? "恢复"
          : action === "reset_count"
            ? "重置下载次数"
            : "延长 30 天";
    if (!confirm(`确定对「${g.project_title ?? g.project_id}」的凭证执行「${label}」？`))
      return;

    const res = await fetch(`/api/admin/grants/${g.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "操作失败，请重试");
      return;
    }
    load();
  }

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            交付凭证
          </h1>
          <p className="mt-1 text-sm text-muted">
            共 {total} 条。用户下载走凭证链接，可在此撤销 / 延期 / 重置次数。
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(q.trim());
          }}
          className="flex items-center gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索项目 / 邮箱 / 兑换码"
            aria-label="搜索交付凭证"
            className="w-56 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            搜索
          </button>
        </form>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">状态：</span>
        {["", "active", "expired", "exhausted", "revoked"].map((s) => (
          <button
            key={s || "all"}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              status === s
                ? "bg-primary text-white"
                : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {s === "" ? "全部" : STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">归属</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">下载</th>
              <th className="px-4 py-3 font-medium">有效期</th>
              <th className="px-4 py-3 font-medium">创建</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : grants.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  暂无凭证
                </td>
              </tr>
            ) : (
              grants.map((g) => (
                <tr key={g.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">
                      {g.project_title ?? g.project_id}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {g.token.slice(0, 12)}…
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {g.user_email ? (
                      <span className="text-ink">{g.user_email}</span>
                    ) : (
                      <span className="text-muted">访客（cookie）</span>
                    )}
                    {g.code && (
                      <div className="mt-0.5 font-mono text-[11px] text-muted">
                        {g.code}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_CLS[g.status]}`}
                    >
                      {STATUS_LABEL[g.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {g.download_count}
                    {g.max_downloads > 0 ? ` / ${g.max_downloads}` : ""}
                    {g.last_download_at && (
                      <div className="mt-0.5 text-[11px] text-muted">
                        最近 {g.last_download_at}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {g.expires_at || "永久"}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {g.created_at}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {g.revoked ? (
                        <button
                          onClick={() => act(g, "restore")}
                          className="text-sm text-success hover:underline"
                        >
                          恢复
                        </button>
                      ) : (
                        <button
                          onClick={() => act(g, "revoke")}
                          className="text-sm text-red-500 hover:underline"
                        >
                          撤销
                        </button>
                      )}
                      <button
                        onClick={() => act(g, "extend", { days: 30 })}
                        className="text-sm text-primary hover:underline"
                      >
                        延期30天
                      </button>
                      <button
                        onClick={() => act(g, "reset_count")}
                        className="text-sm text-ink-soft hover:underline"
                      >
                        重置次数
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button
            onClick={() => setPage((p) => Math.max(p - 1, 1))}
            disabled={page <= 1}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-muted">
            第 {page} / {totalPages} 页
          </span>
          <button
            onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
            disabled={page >= totalPages}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}
