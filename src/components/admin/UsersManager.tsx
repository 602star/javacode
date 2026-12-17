"use client";

import { useEffect, useState } from "react";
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

export default function UsersManager() {
  const { toast, confirmDialog } = useAdminFeedback();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [hasGrant, setHasGrant] = useState("");
  const [sort, setSort] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [hydrated, setHydrated] = useState(false);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const initialQ = readUrlParam("q");
      setQ(initialQ);
      setQuery(initialQ);
      setStatus(readUrlParam("status"));
      setHasGrant(readUrlParam("hasGrant"));
      setSort(readUrlParam("sort"));
      setFrom(readUrlParam("from"));
      setTo(readUrlParam("to"));
      setPage(readUrlInt("page", 1));
      setPageSize(readUrlInt("pageSize", 20));
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useSyncUrlParams(
    {
      q: query,
      status,
      hasGrant,
      sort,
      from,
      to,
      page,
      pageSize,
    },
    hydrated
  );

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      if (!hydrated) return null;
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (status) params.set("status", status);
      if (hasGrant) params.set("hasGrant", hasGrant);
      if (sort) params.set("sort", sort);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      try {
        const res = await fetch(`/api/admin/users?${params.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { __error: data.error || `加载用户列表失败（HTTP ${res.status}）` };
        }
        return data;
      } catch {
        return { __error: "网络错误，无法加载用户列表" };
      }
    },
    [hydrated, query, status, hasGrant, sort, from, to, page, pageSize],
    (data: { __error?: string; users?: unknown[]; total?: number } | null) => {
      if (!data) return;
      if (data.__error) {
        setLoadError(data.__error);
        return;
      }
      setLoadError("");
      setUsers((data.users as UserRow[]) || []);
      setTotal(data.total || 0);
      setSelectedIds([]);
    }
  );

  function toggleSelect(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function bulkStatus(next: "active" | "banned") {
    if (selectedIds.length === 0) return;
    const label = next === "banned" ? "批量禁用" : "批量启用";
    const ok = await confirmDialog({
      title: label,
      message:
        next === "banned"
          ? `确定禁用已勾选的 ${selectedIds.length} 个用户？禁用将同时冻结其名下有效下载凭证。`
          : `确定启用已勾选的 ${selectedIds.length} 个用户？`,
      danger: next === "banned",
      confirmText: label,
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, status: next }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(`${label}成功，共影响 ${d.updated ?? selectedIds.length} 人`);
        setSelectedIds([]);
        load();
      } else {
        toast(d.error || "批量操作失败", "error");
      }
    } catch {
      toast("网络错误，批量操作失败", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  async function toggleStatus(u: UserRow) {
    const next = u.status === "active" ? "banned" : "active";
    const label = next === "banned" ? "禁用" : "启用";
    const ok = await confirmDialog({
      title: `${label}用户`,
      message: `确定${label}用户「${u.email}」？`,
      danger: next === "banned",
      confirmText: label,
    });
    if (!ok) return;
    setRowBusyId(u.id);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast(data.error || `${label}失败，请重试`, "error");
        return;
      }
      toast(`已${label}用户「${u.email}」`);
      load();
    } catch {
      toast(`网络错误，${label}失败`, "error");
    } finally {
      setRowBusyId(null);
    }
  }

  async function remove(u: UserRow) {
    const ok = await confirmDialog({
      title: "删除用户",
      message: `确定删除用户「${u.email}」？\n\n其名下 ${u.grant_count} 条下载凭证将一并撤销（已下载的链接会失效）。`,
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    setRowBusyId(u.id);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast(data.error || "删除失败，请重试", "error");
        return;
      }
      toast(`已删除用户「${u.email}」`);
      load();
    } catch {
      toast("网络错误，删除失败", "error");
    } finally {
      setRowBusyId(null);
    }
  }
  const exportParams = new URLSearchParams({ export: "csv" });
  if (query) exportParams.set("q", query);
  if (status) exportParams.set("status", status);
  if (hasGrant) exportParams.set("hasGrant", hasGrant);
  if (from) exportParams.set("from", from);
  if (to) exportParams.set("to", to);

  const hasFilters = Boolean(query || status || hasGrant || sort || from || to);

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
          className="flex flex-wrap items-center gap-2"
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
          <select
            value={sort}
            onChange={(e) => {
              setPage(1);
              setSort(e.target.value);
            }}
            aria-label="排序方式"
            className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
          >
            <option value="">按注册时间</option>
            <option value="last_login">按最近登录</option>
            <option value="grants_desc">按凭证数最多</option>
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
              setSort("");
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

      {selectedIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/50 px-3.5 py-2 text-xs">
          <span className="font-medium text-ink">
            已选 {selectedIds.length} 位用户
          </span>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => bulkStatus("active")}
            className="rounded-md bg-primary px-2.5 py-1 font-medium text-white hover:bg-primary/90 disabled:opacity-40"
          >
            批量启用
          </button>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={() => bulkStatus("banned")}
            className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-red-600 hover:bg-red-100 disabled:opacity-40"
          >
            批量禁用
          </button>
        </div>
      )}

      {loadError && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={load}
            className="shrink-0 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
          >
            重试
          </button>
        </div>
      )}

      <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={
                    users.length > 0 &&
                    users.every((u) => selectedIds.includes(u.id))
                  }
                  onChange={(e) =>
                    setSelectedIds(
                      e.target.checked ? users.map((u) => u.id) : []
                    )
                  }
                  aria-label="全选本页用户"
                />
              </th>
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">凭证</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">注册时间</th>
              <th className="px-4 py-3 font-medium">最近登录</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading || !hydrated ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  暂无用户
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(u.id)}
                      onChange={() => toggleSelect(u.id)}
                      aria-label={`选择用户 ${u.email}`}
                    />
                  </td>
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
                        disabled={rowBusyId === u.id || bulkBusy}
                        className="text-sm text-ink-soft hover:text-primary hover:underline disabled:opacity-40"
                      >
                        {u.status === "active" ? "禁用" : "启用"}
                      </button>
                      <button
                        onClick={() => remove(u)}
                        disabled={rowBusyId === u.id || bulkBusy}
                        className="text-sm text-red-500 hover:underline disabled:opacity-40"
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

      <AdminPagination
        page={page}
        total={total}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        unit="人"
      />
    </div>
  );
}
