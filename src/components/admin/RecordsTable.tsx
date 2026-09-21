"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type LogRow = {
  id: number;
  code: string;
  project_id: string;
  project_title: string | null;
  ip: string | null;
  email: string | null;
  result: string;
  created_at: string;
};

const PAGE_SIZE = 20;

export default function RecordsTable() {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const { loading } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (filter) params.set("result", filter);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/records?${params.toString()}`);
      return await res.json();
    },
    [filter, page],
    (data: { logs?: unknown[]; total?: number }) => {
      setLogs((data.logs as LogRow[]) || []);
      setTotal(data.total || 0);
    }
  );

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-ink">兑换记录</h1>
      <p className="mt-1 text-sm text-muted">共 {total} 条兑换记录</p>

      <div className="mt-6 flex items-center gap-2">
        <span className="text-sm text-muted">结果筛选：</span>
        {["", "success", "fail"].map((s) => (
          <button
            key={s || "all"}
            onClick={() => {
              setFilter(s);
              setPage(1);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              filter === s
                ? "bg-primary text-white"
                : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {s === "" ? "全部" : s === "success" ? "成功" : "失败"}
          </button>
        ))}
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[780px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">兑换码</th>
              <th className="px-4 py-3 font-medium">项目</th>
              <th className="px-4 py-3 font-medium">邮箱</th>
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
                  暂无记录
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-mono text-xs text-ink">{l.code}</td>
                  <td className="px-4 py-3 text-ink-soft">{l.project_title || "—"}</td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.email || "—"}</td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.ip || "—"}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        l.result === "success"
                          ? "bg-success/10 text-success"
                          : "bg-red-100 text-red-600"
                      }`}
                    >
                      {l.result === "success" ? "成功" : "失败"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{l.created_at}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 分页 */}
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
