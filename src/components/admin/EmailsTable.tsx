"use client";

import { Fragment, useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";

type EmailRow = {
  id: number;
  recipient: string;
  subject: string;
  body: string;
  status: string;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  sent: { label: "已发送", cls: "bg-success/10 text-success" },
  pending: { label: "待发送", cls: "bg-line text-muted" },
  skipped: { label: "未配置SMTP", cls: "bg-amber-100 text-amber-700" },
  failed: { label: "发送失败", cls: "bg-red-100 text-red-600" },
};

const PAGE_SIZE = 20;

export default function EmailsTable() {
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [configured, setConfigured] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [resendingId, setResendingId] = useState<number | null>(null);
  const [bulkResending, setBulkResending] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const params = new URLSearchParams();
      if (filter) params.set("status", filter);
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));
      const res = await fetch(`/api/admin/emails?${params.toString()}`);
      return await res.json();
    },
    [filter, page],
    (data: {
      emails?: unknown[];
      total?: number;
      configured?: boolean;
    }) => {
      setEmails((data.emails as EmailRow[]) || []);
      setTotal(data.total || 0);
      setConfigured(Boolean(data.configured));
    }
  );

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  async function handleResend(m: EmailRow) {
    if (!confirm(`确定重新发送邮件给「${m.recipient}」？`)) return;
    setResendingId(m.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/emails/${m.id}/resend`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({ ok: true, text: `已重新发送至 ${m.recipient}` });
        load();
      } else {
        setNotice({ ok: false, text: data.error || "重发失败" });
        load();
      }
    } catch {
      setNotice({ ok: false, text: "网络错误，重发失败" });
    } finally {
      setResendingId(null);
    }
  }

  async function handleBulkResend() {
    if (!confirm("确定一键重发最近 30 封失败/未发送的邮件？")) return;
    setBulkResending(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/emails", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({
          ok: true,
          text:
            data.total === 0
              ? "没有待重发的失败/未发邮件"
              : `批量重发完成：成功 ${data.sent} 封，失败 ${data.failed} 封`,
        });
        load();
      } else {
        setNotice({ ok: false, text: data.error || "批量重发失败" });
      }
    } catch {
      setNotice({ ok: false, text: "网络错误，批量重发失败" });
    } finally {
      setBulkResending(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">邮件发件箱</h1>
          <p className="mt-1 text-sm text-muted">
            兑换交付与通知邮件记录，共 {total} 封（自动渲染 HTML 卡片样式）
          </p>
        </div>
        {configured && (
          <button
            type="button"
            disabled={bulkResending}
            onClick={handleBulkResend}
            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-primary hover:text-primary disabled:opacity-40"
          >
            {bulkResending ? "批量重发中..." : "🔁 一键重发失败/未发邮件"}
          </button>
        )}
      </div>

      {!configured && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          未配置 SMTP：邮件已存入发件箱但未实际发送。请到
          <a
            href="/admin/settings"
            className="mx-1 font-medium underline underline-offset-2"
          >
            站点设置 → 邮件发送（SMTP）
          </a>
          填写并保存，保存后立即生效。也可在此查看待发内容并人工补发。
        </div>
      )}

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

      <div className="mt-6 flex items-center gap-2">
        <span className="text-sm text-muted">状态筛选：</span>
        {["", "sent", "skipped", "failed"].map((s) => (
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
            {s === "" ? "全部" : STATUS_META[s]?.label || s}
          </button>
        ))}
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">收件人</th>
              <th className="px-4 py-3 font-medium">主题</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">创建时间</th>
              <th className="px-4 py-3 font-medium">内容</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  加载中...
                </td>
              </tr>
            ) : emails.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
                  暂无邮件
                </td>
              </tr>
            ) : (
              emails.map((m) => (
                <Fragment key={m.id}>
                  <tr className="border-b border-line">
                    <td className="px-4 py-3 text-ink">{m.recipient}</td>
                    <td className="px-4 py-3 text-ink-soft">{m.subject}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                          STATUS_META[m.status]?.cls || "bg-line text-muted"
                        }`}
                      >
                        {STATUS_META[m.status]?.label || m.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-soft">
                      {m.created_at}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() =>
                            setExpanded(expanded === m.id ? null : m.id)
                          }
                          className="text-xs text-primary hover:underline"
                        >
                          {expanded === m.id ? "收起" : "查看"}
                        </button>
                        {m.status !== "sent" && (
                          <button
                            onClick={() => handleResend(m)}
                            disabled={resendingId === m.id}
                            className="text-xs font-medium text-success hover:underline disabled:opacity-40"
                          >
                            {resendingId === m.id ? "发送中..." : "重发"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expanded === m.id && (
                    <tr className="border-b border-line">
                      <td colSpan={5} className="bg-bg px-4 py-3">
                        <pre className="whitespace-pre-wrap font-sans text-xs text-ink-soft">
                          {m.body}
                        </pre>
                        {m.error && (
                          <p className="mt-2 text-xs text-red-600">
                            错误：{m.error}
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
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
