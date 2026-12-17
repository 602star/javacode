"use client";

import { useState } from "react";
import Link from "next/link";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import CopyButton from "@/components/CopyButton";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type Detail = {
  user: {
    id: number;
    email: string;
    nickname: string | null;
    status: string;
    admin_note: string | null;
    created_at: string;
    last_login_at: string | null;
  };
  redeems: Array<{
    id: number;
    code: string;
    project_id: string;
    project_title?: string | null;
    ip: string | null;
    result: string;
    created_at: string;
  }>;
  downloads: Array<{
    id: number;
    project_id: string;
    project_title?: string | null;
    channel?: string | null;
    item_label?: string | null;
    ip: string | null;
    user_agent: string | null;
    result: string;
    created_at: string;
  }>;
  grants: Array<{
    id: number;
    project_id: string;
    project_title?: string | null;
    code: string | null;
    max_downloads: number;
    download_count: number;
    expires_at: string | null;
    revoked: number;
    status?: "active" | "revoked" | "expired" | "exhausted";
    created_at: string;
    last_download_at: string | null;
  }>;
  favorites: Array<{
    project_id: string;
    project_title: string | null;
    price: string | null;
    project_status: string | null;
    created_at: string;
  }>;
  reviews: Array<{
    id: number;
    project_id: string;
    project_title: string | null;
    rating: number;
    content: string;
    status: string;
    admin_reply: string | null;
    created_at: string;
  }>;
  issues: Array<{
    id: number;
    grant_id: number;
    project_id: string;
    project_title: string | null;
    issue_type: string;
    description: string;
    status: string;
    admin_note: string | null;
    created_at: string;
    handled_at: string | null;
  }>;
  counts: {
    redeems: number;
    downloads: number;
    grants: number;
    favorites: number;
    reviews: number;
    issues: number;
  };
  truncated: {
    redeems: boolean;
    downloads: boolean;
    grants: boolean;
    favorites: boolean;
    reviews: boolean;
    issues: boolean;
  };
};

type Tab = "redeems" | "downloads" | "grants" | "favorites" | "reviews" | "issues";

const RESULT_LABEL: Record<string, string> = {
  ok: "成功",
  success: "成功",
  fail: "失败",
  failed: "失败",
  expired: "已过期",
  revoked: "已撤销",
  quota: "超出次数",
};

const ISSUE_TYPE_LABEL: Record<string, string> = {
  broken_link: "链接失效",
  extract_code: "提取码/缺文件",
  missing_file: "缺文件",
  run_error: "运行/环境报错",
  other: "其他售后",
};

function resultStyle(r: string): string {
  const ok = r === "ok" || r === "success";
  const expired = r === "expired";
  if (ok) return "bg-success/10 text-success";
  if (expired) return "bg-line text-muted";
  return "bg-red-100 text-red-600";
}

export default function UserDetail({ id }: { id: number }) {
  const { toast, confirmDialog } = useAdminFeedback();
  const [data, setData] = useState<Detail | null>(null);
  const [tab, setTab] = useState<Tab>("redeems");
  const [tempPwd, setTempPwd] = useState<string | null>(null);
  const [resettingPwd, setResettingPwd] = useState(false);
  const [noteInput, setNoteInput] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [noteMsg, setNoteMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { loading, refresh } = useFetchOnMount(
    async () => {
      const res = await fetch(`/api/admin/users/${id}`);
      if (!res.ok) throw new Error("load failed");
      return await res.json();
    },
    [id],
    (d: Detail) => {
      setData(d);
      setNoteInput(d.user.admin_note || "");
    }
  );

  async function saveAdminNote() {
    setSavingNote(true);
    setNoteMsg(null);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_note", adminNote: noteInput }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setNoteMsg({ ok: true, text: "已保存内部备注" });
        refresh();
      } else {
        setNoteMsg({ ok: false, text: d.error || "保存失败" });
      }
    } catch {
      setNoteMsg({ ok: false, text: "网络错误，保存失败" });
    } finally {
      setSavingNote(false);
    }
  }

  async function actGrant(
    grantId: number,
    action: "extend" | "reset_count" | "revoke" | "restore"
  ) {
    const label =
      action === "extend"
        ? "延长 30 天"
        : action === "reset_count"
          ? "重置下载次数"
          : action === "revoke"
            ? "撤销"
            : "恢复";
    const ok = await confirmDialog({
      title: `${label}凭证`,
      message: `确定对该凭证执行「${label}」？`,
      danger: action === "revoke",
      confirmText: label,
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/grants/${grantId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "extend" ? { action, days: 30 } : { action }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d.error || "操作失败", "error");
      return;
    }
    toast(`已对凭证执行「${label}」`);
    refresh();
  }

  async function toggleStatus() {
    if (!data) return;
    const next = data.user.status === "active" ? "banned" : "active";
    const label = next === "banned" ? "禁用" : "启用";
    const ok = await confirmDialog({
      title: `${label}用户`,
      message: `确定${label}用户「${data.user.email}」？`,
      danger: next === "banned",
      confirmText: label,
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.error || `${label}失败，请重试`, "error");
      return;
    }
    toast(`已${label}用户「${data.user.email}」`);
    refresh();
  }

  async function resetUserPassword() {
    if (!data) return;
    const ok = await confirmDialog({
      title: "重置用户登录密码",
      message: `确定重置用户「${data.user.email}」的登录密码？\n重置后该用户的现有登录会话会立即失效，并生成一次性临时密码。`,
      danger: true,
      confirmText: "确认重置",
    });
    if (!ok) return;
    setResettingPwd(true);
    setTempPwd(null);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_password" }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.tempPassword) {
        setTempPwd(d.tempPassword);
        toast("已生成一次性临时密码");
      } else {
        toast(d.error || "重置失败", "error");
      }
    } finally {
      setResettingPwd(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-muted">加载中...</div>;
  }
  if (!data) {
    return (
      <div>
        <p className="text-sm text-red-600">用户不存在或加载失败。</p>
        <Link href="/admin/users" className="mt-2 inline-block text-sm text-primary underline">
          ← 返回用户列表
        </Link>
      </div>
    );
  }

  const { user, counts, truncated } = data;

  const tabs: Array<{ key: Tab; label: string; count: number }> = [
    { key: "redeems", label: "兑换记录", count: counts.redeems },
    { key: "downloads", label: "下载记录", count: counts.downloads },
    { key: "grants", label: "交付凭证", count: counts.grants },
    { key: "favorites", label: "收藏列表", count: counts.favorites },
    { key: "reviews", label: "评价记录", count: counts.reviews },
    { key: "issues", label: "售后反馈", count: counts.issues },
  ];

  return (
    <div>
      <Link href="/admin/users" className="text-sm text-muted hover:text-primary hover:underline">
        ← 返回用户列表
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            {user.nickname || user.email}
          </h1>
          <p className="mt-1 text-sm text-muted">{user.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={resettingPwd}
            onClick={resetUserPassword}
            className="rounded-lg border border-line px-4 py-2 text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            {resettingPwd ? "重置中..." : "🔑 重置密码"}
          </button>
          <button
            onClick={toggleStatus}
            className={`rounded-lg border px-4 py-2 text-sm transition-colors ${
              user.status === "active"
                ? "border-line text-ink-soft hover:border-amber-400 hover:text-amber-600"
                : "border-line text-ink-soft hover:border-success hover:text-success"
            }`}
          >
            {user.status === "active" ? "禁用该用户" : "启用该用户"}
          </button>
        </div>
      </div>

      {tempPwd && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex flex-wrap items-center gap-2">
            <span>临时密码（仅本次显示，请发给用户登录后尽快修改）：</span>
            <code className="rounded bg-white px-2 py-0.5 font-mono font-bold text-ink">
              {tempPwd}
            </code>
            <CopyButton text={tempPwd} />
          </div>
          <button
            type="button"
            onClick={() => setTempPwd(null)}
            className="text-xs text-muted hover:text-ink"
          >
            关闭
          </button>
        </div>
      )}

      {/* —— 基本信息 —— */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          {
            label: "状态",
            value: user.status === "active" ? "正常" : "已禁用",
            danger: user.status !== "active",
          },
          { label: "注册时间", value: user.created_at },
          { label: "最近登录", value: user.last_login_at || "从未登录" },
          { label: "用户 ID", value: `#${user.id}` },
        ].map((f) => (
          <div key={f.label} className="rounded-xl border border-line bg-surface px-4 py-3">
            <div className="text-xs text-muted">{f.label}</div>
            <div
              className={`mt-1 text-sm font-medium ${
                f.danger ? "text-red-600" : "text-ink"
              }`}
            >
              {f.value}
            </div>
          </div>
        ))}
      </div>

      {/* —— 客服内部备注（仅后台可见） —— */}
      <div className="mt-4 rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-ink">
            📝 客服内部备注（仅管理员/客服可见）
          </div>
          {noteMsg && (
            <span
              className={`text-xs ${noteMsg.ok ? "text-success" : "text-red-600"}`}
            >
              {noteMsg.text}
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <textarea
            rows={2}
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="例如：老客户 / VIP / 2026毕设定制意向 / 曾补发过一次网盘链接..."
            className="flex-1 rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={savingNote}
            onClick={saveAdminNote}
            className="shrink-0 self-end rounded-lg bg-primary px-4 py-2 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-40"
          >
            {savingNote ? "保存中..." : "保存备注"}
          </button>
        </div>
      </div>

      {/* —— Tab —— */}
      <div role="tablist" className="mt-6 flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              tab === t.key
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
            <span className="ml-1.5 text-xs text-muted">{t.count}</span>
          </button>
        ))}
      </div>

      {truncated[tab] && (
        <p className="mt-3 text-xs text-muted">
          仅显示最近 50 条，共 {counts[tab]} 条。
        </p>
      )}

      {tab === "issues" && (
        <div className="mt-3 flex justify-end">
          <Link
            href={`/admin/issues?q=${encodeURIComponent(user.email)}`}
            className="text-xs font-medium text-primary hover:underline"
          >
            前往工单中心 →
          </Link>
        </div>
      )}

      {/* —— 内容 —— */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            {tab === "redeems" && (
              <>
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">时间</th>
                    <th className="px-4 py-2.5 font-medium">兑换码</th>
                    <th className="px-4 py-2.5 font-medium">项目</th>
                    <th className="px-4 py-2.5 font-medium">结果</th>
                    <th className="px-4 py-2.5 font-medium">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.redeems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted">
                        暂无兑换记录
                      </td>
                    </tr>
                  ) : (
                    data.redeems.map((r) => (
                      <tr key={r.id} className="hover:bg-bg">
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                          {r.created_at}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-ink-soft">
                          {r.code}
                        </td>
                        <td className="px-4 py-2.5 text-ink-soft">
                          {r.project_title || r.project_id}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-medium ${resultStyle(
                              r.result
                            )}`}
                          >
                            {RESULT_LABEL[r.result] ?? r.result}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-muted">
                          {r.ip ?? "-"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </>
            )}

            {tab === "downloads" && (
              <>
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">时间</th>
                    <th className="px-4 py-2.5 font-medium">项目</th>
                    <th className="px-4 py-2.5 font-medium">下载项</th>
                    <th className="px-4 py-2.5 font-medium">结果</th>
                    <th className="px-4 py-2.5 font-medium">IP</th>
                    <th className="px-4 py-2.5 font-medium">User-Agent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.downloads.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-muted">
                        暂无下载记录
                      </td>
                    </tr>
                  ) : (
                    data.downloads.map((d) => (
                      <tr key={d.id} className="hover:bg-bg">
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                          {d.created_at}
                        </td>
                        <td className="px-4 py-2.5 text-ink-soft">
                          {d.project_title || d.project_id}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-ink-soft">
                          {d.item_label || "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-medium ${resultStyle(
                              d.result
                            )}`}
                          >
                            {RESULT_LABEL[d.result] ?? d.result}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-muted">
                          {d.ip ?? "-"}
                        </td>
                        <td
                          className="max-w-xs truncate px-4 py-2.5 text-xs text-muted"
                          title={d.user_agent ?? ""}
                        >
                          {d.user_agent ?? "-"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </>
            )}

            {tab === "grants" && (
              <>
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">创建时间</th>
                    <th className="px-4 py-2.5 font-medium">项目</th>
                    <th className="px-4 py-2.5 font-medium">来源码</th>
                    <th className="px-4 py-2.5 font-medium">下载次数</th>
                    <th className="px-4 py-2.5 font-medium">过期时间</th>
                    <th className="px-4 py-2.5 font-medium">状态</th>
                    <th className="px-4 py-2.5 font-medium">快捷操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.grants.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-muted">
                        暂无交付凭证
                      </td>
                    </tr>
                  ) : (
                    data.grants.map((g) => {
                      const statusKey =
                        g.status ??
                        (g.revoked
                          ? "revoked"
                          : g.expires_at && new Date(g.expires_at) < new Date()
                            ? "expired"
                            : "active");
                      const state =
                        statusKey === "revoked"
                          ? { label: "已撤销", cls: "bg-red-100 text-red-600" }
                          : statusKey === "expired"
                            ? { label: "已过期", cls: "bg-line text-muted" }
                            : statusKey === "exhausted"
                              ? { label: "部分/已用尽", cls: "bg-amber-100 text-amber-700" }
                              : { label: "有效", cls: "bg-success/10 text-success" };
                      return (
                        <tr key={g.id} className="hover:bg-bg">
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                            {g.created_at}
                          </td>
                          <td className="px-4 py-2.5 text-ink-soft">
                            {g.project_title || g.project_id}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-muted">
                            {g.code ?? "-"}
                          </td>
                          <td className="px-4 py-2.5 text-ink-soft">
                            {g.download_count}
                            {g.max_downloads > 0 ? `（单项上限 ${g.max_downloads}）` : " / 不限"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                            {g.expires_at || "永久"}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-xs font-medium ${state.cls}`}
                            >
                              {state.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => actGrant(g.id, "extend")}
                                className="text-primary hover:underline"
                              >
                                +30天
                              </button>
                              <button
                                type="button"
                                onClick={() => actGrant(g.id, "reset_count")}
                                className="text-ink-soft hover:text-primary hover:underline"
                              >
                                重置次数
                              </button>
                              {g.revoked ? (
                                <button
                                  type="button"
                                  onClick={() => actGrant(g.id, "restore")}
                                  className="text-success hover:underline"
                                >
                                  恢复
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => actGrant(g.id, "revoke")}
                                  className="text-red-500 hover:underline"
                                >
                                  撤销
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </>
            )}

            {tab === "favorites" && (
              <>
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">收藏时间</th>
                    <th className="px-4 py-2.5 font-medium">项目</th>
                    <th className="px-4 py-2.5 font-medium">参考价</th>
                    <th className="px-4 py-2.5 font-medium">项目状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.favorites.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-muted">
                        暂无收藏记录
                      </td>
                    </tr>
                  ) : (
                    data.favorites.map((f) => (
                      <tr key={f.project_id} className="hover:bg-bg">
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                          {f.created_at}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link
                            href={`/project/${f.project_id}`}
                            target="_blank"
                            className="text-primary hover:underline"
                          >
                            {f.project_title || f.project_id}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-ink-soft">
                          {f.price || "—"}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-muted">
                          {f.project_status === "published" ? "已上架" : f.project_status || "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </>
            )}

            {tab === "reviews" && (
              <>
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">时间</th>
                    <th className="px-4 py-2.5 font-medium">项目</th>
                    <th className="px-4 py-2.5 font-medium">评分</th>
                    <th className="px-4 py-2.5 font-medium">评价内容</th>
                    <th className="px-4 py-2.5 font-medium">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.reviews.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted">
                        暂无评价记录
                      </td>
                    </tr>
                  ) : (
                    data.reviews.map((r) => (
                      <tr key={r.id} className="hover:bg-bg">
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                          {r.created_at}
                        </td>
                        <td className="px-4 py-2.5 text-ink-soft">
                          {r.project_title || r.project_id}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-amber-500">
                          {"★".repeat(r.rating)}
                        </td>
                        <td className="max-w-md px-4 py-2.5 text-xs text-ink-soft">
                          <div>{r.content}</div>
                          {r.admin_reply && (
                            <div className="mt-1 text-primary">
                              官方回复：{r.admin_reply}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          <span
                            className={`rounded px-1.5 py-0.5 font-medium ${
                              r.status === "published"
                                ? "bg-success/10 text-success"
                                : "bg-line text-muted"
                            }`}
                          >
                            {r.status === "published" ? "展示中" : "已隐藏"}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </>
            )}

            {tab === "issues" && (
              <>
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">时间</th>
                    <th className="px-4 py-2.5 font-medium">项目</th>
                    <th className="px-4 py-2.5 font-medium">类型</th>
                    <th className="px-4 py-2.5 font-medium">反馈与处理</th>
                    <th className="px-4 py-2.5 font-medium">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.issues.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted">
                        暂无售后反馈
                      </td>
                    </tr>
                  ) : (
                    data.issues.map((it) => (
                      <tr key={it.id} className="hover:bg-bg">
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                          {it.created_at}
                        </td>
                        <td className="px-4 py-2.5 text-ink-soft">
                          {it.project_title || it.project_id}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                          {ISSUE_TYPE_LABEL[it.issue_type] ?? it.issue_type}
                        </td>
                        <td className="max-w-md px-4 py-2.5 text-xs text-ink-soft">
                          <div>{it.description}</div>
                          {it.admin_note && (
                            <div className="mt-1 text-primary">
                              处理备注：{it.admin_note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          <Link
                            href={`/admin/issues?q=${encodeURIComponent(user.email)}`}
                            className={`rounded px-1.5 py-0.5 font-medium ${
                              it.status === "open"
                                ? "bg-red-100 text-red-700"
                                : it.status === "resolved"
                                  ? "bg-success/10 text-success"
                                  : "bg-line text-muted"
                            }`}
                          >
                            {it.status === "open"
                              ? "待处理"
                              : it.status === "resolved"
                                ? "已解决"
                                : "已关闭"}
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}