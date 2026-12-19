"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type CampaignRow = {
  id: number;
  subject: string;
  audience_type: string;
  audience_label: string;
  total_count: number;
  sent_count: number;
  failed_count: number;
  cancelled_count: number;
  pending_count: number;
  status: string;
  scheduled_at: string | null;
  throttle_ms: number;
  include_unsubscribe: number;
  created_by: string | null;
  created_at: string;
  completed_at: string | null;
};

const CAMPAIGN_STATUS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: "定时待发", cls: "bg-indigo-100 text-indigo-700" },
  queued: { label: "排队中", cls: "bg-amber-100 text-amber-700" },
  sending: { label: "发送中", cls: "bg-blue-100 text-blue-700" },
  completed: { label: "已完成", cls: "bg-emerald-100 text-emerald-700" },
  cancelled: { label: "已取消", cls: "bg-line text-muted" },
};

function fmtTime(raw: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleString("zh-CN", { hour12: false });
}

export default function EmailCampaignsPanel({
  onInspectOutbox,
}: {
  onInspectOutbox: (campaignId: number) => void;
}) {
  const { toast, confirmDialog } = useAdminFeedback();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [optOutCount, setOptOutCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/emails/campaigns");
      if (res.ok) {
        const data = await res.json();
        setCampaigns(data.campaigns || []);
        setOptOutCount(data.optOutCount || 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // 有正在发送中的批次时每 5 秒自动刷新进度
    const timer = setInterval(() => {
      void load();
    }, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function runAction(c: CampaignRow, action: "cancel" | "retry_failed") {
    const ok = await confirmDialog({
      title: action === "cancel" ? "取消待发队列" : "重发该批次失败邮件",
      message:
        action === "cancel"
          ? `确定取消批次 #${c.id} 中尚未发送的 ${c.pending_count} 封邮件？已发出的不受影响。`
          : `确定将批次 #${c.id} 中 ${c.failed_count} 封失败/跳过邮件重新加入发送队列？`,
      danger: action === "cancel",
      confirmText: action === "cancel" ? "确认取消" : "立即重发",
    });
    if (!ok) return;

    setBusyId(c.id);
    try {
      const res = await fetch(`/api/admin/emails/campaigns/${c.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(data.message || "操作成功");
        await load();
      } else {
        toast(data.error || "操作失败", "error");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-xs text-muted">
        <div>
          群发任务采用<strong className="mx-1 text-ink">持久化队列 + 速率节流</strong>
          投递，重启服务后自动续发不丢信。
          {optOutCount > 0 && (
            <span className="ml-2">
              当前全站营销退订邮箱：<strong className="text-ink">{optOutCount} 个</strong>
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-line bg-bg px-3 py-1 text-xs text-ink-soft hover:border-primary hover:text-primary"
        >
          刷新进度
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
          加载中...
        </div>
      ) : campaigns.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center text-sm text-muted">
          暂无群发批次记录，前往「主动群发」发起首次群发后可在此跟踪进度。
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const st = CAMPAIGN_STATUS[c.status] || {
              label: c.status,
              cls: "bg-line text-muted",
            };
            const done = c.sent_count + c.failed_count + c.cancelled_count;
            const pct = c.total_count > 0 ? Math.round((done / c.total_count) * 100) : 0;

            return (
              <div
                key={c.id}
                className="rounded-2xl border border-line bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted">#{c.id}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${st.cls}`}>
                        {st.label}
                      </span>
                      <span className="truncate font-semibold text-ink">{c.subject}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                      <span>受众：{c.audience_label}</span>
                      <span>节流：{c.throttle_ms}ms/封</span>
                      <span>创建人：{c.created_by || "系统"}</span>
                      <span>创建：{c.created_at}</span>
                      {c.scheduled_at && (
                        <span className="text-indigo-600">
                          预约：{fmtTime(c.scheduled_at)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onInspectOutbox(c.id)}
                      className="rounded-lg border border-line bg-bg px-2.5 py-1 text-ink-soft hover:border-primary hover:text-primary"
                    >
                      查看明细
                    </button>
                    {c.failed_count > 0 && (
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void runAction(c, "retry_failed")}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        重发失败 ({c.failed_count})
                      </button>
                    )}
                    {c.pending_count > 0 && (
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void runAction(c, "cancel")}
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-red-600 hover:bg-red-100 disabled:opacity-50"
                      >
                        取消待发 ({c.pending_count})
                      </button>
                    )}
                  </div>
                </div>

                {/* 进度条与计数器 */}
                <div className="mt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-muted">
                      <span>总计 <strong className="text-ink">{c.total_count}</strong></span>
                      <span className="text-emerald-600">成功 <strong>{c.sent_count}</strong></span>
                      {c.pending_count > 0 && (
                        <span className="text-blue-600">待发 <strong>{c.pending_count}</strong></span>
                      )}
                      {c.failed_count > 0 && (
                        <span className="text-red-600">失败 <strong>{c.failed_count}</strong></span>
                      )}
                      {c.cancelled_count > 0 && (
                        <span>已取消 <strong>{c.cancelled_count}</strong></span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-muted">{pct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
