"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type DownloadRow = {
  id: number;
  project_title: string | null;
  project_id: string | null;
  channel: string | null;
  item_label: string | null;
  user_email: string | null;
  ip: string | null;
  user_agent: string | null;
  result: string;
  created_at: string;
};

const PAGE_SIZE = 20;

const RESULT_LABEL: Record<string, string> = {
  success: "成功",
  denied: "被拒绝",
  error: "异常",
};

export default function DownloadsTable() {
  const [logs, setLogs] = useState<DownloadRow[]>([]);
  const [result, setResult] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const { loading } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (result) params.set("result", result);
      if (query) params.set("q", query);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/downloads?${params.toString()}`);
      return await res.json();
    },
    [result, query, page],
    (data: { logs?: unknown[]; total?: number }) => {
      setLogs((data.logs as DownloadRow[]) || []);
      setTotal(data.total || 0);
    }
  );

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const exportParams = new URLSearchParams({ export: "csv" });
  if (result) exportParams.set("result", result);
  if (query) exportParams.set("q", query);

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            下载记录
          </h1>
          <p className="mt-1 text-sm text-muted">
            共 {total} 次下载请求。可用于排查「链接被转发」等情况。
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
            placeholder="搜索项目 / 邮箱 / IP"
            aria-label="搜索下载记录"
            className="w-52 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            搜索
          </button>
          <a
            href={`/api/admin/downloads?${exportParams.toString()}`}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            ⬇ 导出 CSV
          </a>
        </form>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">结果：</span>
        {["", "success", "denied"].map((s) => (
          <button
            key={s || "all"}
            onClick={() => {
              setResult(s);
              setPage(1);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              result === s
                ? "bg-primary text-white"
                : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {s === "" ? "全部" : RESULT_LABEL[s]}
          </button>
        ))}
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">下载项</th>
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">IP</th>
              <th className="px-4 py-3 font-medium">结果</th>
              <th className="px-4 py-3 font-medium">时间</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  暂无下载记录
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 text-ink-soft">
                    {l.project_title ?? l.project_id ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {l.item_label ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="rounded bg-bg px-1.5 py-0.5 text-[11px] text-muted">
                          {l.channel === "file"
                            ? "站内"
                            : l.channel === "link"
                              ? "外链"
                              : "交付"}
                        </span>
                        <span className="max-w-[200px] truncate" title={l.item_label}>
                          {l.item_label}
                        </span>
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {l.user_email || "访客"}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.ip || "—"}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        l.result === "success"
                          ? "bg-success/10 text-success"
                          : "bg-red-100 text-red-600"
                      }`}
                    >
                      {RESULT_LABEL[l.result] ?? l.result}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {l.created_at}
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
