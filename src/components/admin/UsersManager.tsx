"use client";

import { useState } from "react";
import Link from "next/link";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import DateRangeFilter from "@/components/admin/DateRangeFilter";

type UserRow = {
  id: number;
  email: string;
  nickname: string | null;
  status: string;
  admin_note?: string | null;
  created_at: string;
  last_login_at: string | null;
  grant_count: number;
  active_grant_count: number;
};

const PAGE_SIZE = 20;

export default function UsersManager() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [hasGrant, setHasGrant] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (status) params.set("status", status);
      if (hasGrant) params.set("hasGrant", hasGrant);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/users?${params.toString()}`);
      return await res.json();
    },
    [query, status, hasGrant, from, to, page],
    (data: { users?: unknown[]; total?: number }) => {
      setUsers((data.users as UserRow[]) || []);
      setTotal(data.total || 0);
    }
  );

  async function toggleStatus(u: UserRow) {
    const next = u.status === "active" ? "banned" : "active";
    const label = next === "banned" ? "禁用" : "启用";
    if (!confirm(`确定${label}用户「${u.email}」？`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || `${label}失败，请重试`);
      return;
    }
    load();
  }

  async function remove(u: UserRow) {
    if (
      !confirm(
        `确定删除用户「${u.email}」？\n\n其名下 ${u.grant_count} 条下载凭证将一并撤销（已下载的链接会失效）。`
      )
    )
      return;
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "删除失败，请重试");
      return;
    }
    load();
  }

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const exportParams = new URLSearchParams({ export: "csv" });
  if (query) exportParams.set("q", query);
  if (status) exportParams.set("status", status);
  if (hasGrant) exportParams.set("hasGrant", hasGrant);
  if (from) exportParams.set("from", from);
  if (to) exportParams.set("to", to);

  const hasFilters = Boolean(query || status || hasGrant || from || to);

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            用户管理
          </h1>
          <p className="mt-1 text-sm text-muted">共 {total} 个注册用户</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(q.trim());
          }}
          className="flex items-center gap-2"
        >
          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
          >
            <option value="">全部状态</option>
            <option value="active">正常</option>
            <option value="banned">已禁用</option>
          </select>
          <select
            value={hasGrant}
            onChange={(e) => {
              setPage(1);
              setHasGrant(e.target.value);
            }}
            aria-label="按购买状态筛选"
            className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
          >
            <option value="">全部用户</option>
            <option value="yes">已购用户</option>
            <option value="no">未购用户</option>
          </select>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索邮箱 / 昵称 / 备注"
            aria-label="搜索用户（邮箱、昵称或备注）"
            className="w-52 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            搜索
          </button>
          <a
            href={`/api/admin/users?${exportParams.toString()}`}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            ⬇ 导出 CSV
          </a>
        </form>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <DateRangeFilter
          label="注册时间："
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
            setPage(1);
          }}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setQuery("");
              setStatus("");
              setHasGrant("");
              setFrom("");
              setTo("");
              setPage(1);
            }}
            className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:border-primary hover:text-primary"
          >
            重置筛选
          </button>
        )}
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">凭证</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">注册时间</th>
              <th className="px-4 py-3 font-medium">最近登录</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  暂无用户
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{u.email}</div>
                    {u.nickname && (
                      <div className="mt-0.5 text-xs text-muted">{u.nickname}</div>
                    )}
                    {u.admin_note && (
                      <div
                        className="mt-1 max-w-[260px] truncate rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800"
                        title={u.admin_note}
                      >
                        📝 {u.admin_note}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {u.active_grant_count} / {u.grant_count}
                    <span className="ml-1 text-xs text-muted">（有效/总数）</span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        u.status === "active"
                          ? "bg-success/10 text-success"
                          : "bg-red-100 text-red-600"
                      }`}
                    >
                      {u.status === "active" ? "正常" : "已禁用"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {u.created_at}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {u.last_login_at || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      <Link
                        href={`/admin/users/${u.id}`}
                        className="text-sm text-primary hover:underline"
                      >
                        详情
                      </Link>
                      <button
                        onClick={() => toggleStatus(u)}
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        {u.status === "active" ? "禁用" : "启用"}
                      </button>
                      <button
                        onClick={() => remove(u)}
                        className="text-sm text-red-500 hover:underline"
                      >
                        删除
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
