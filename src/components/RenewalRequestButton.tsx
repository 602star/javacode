"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function RenewalRequestButton({
  grantId,
  token,
  defaultOpen = false,
}: {
  grantId?: number;
  token?: string;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [reason, setReason] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/user/renewal-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grantId,
          token,
          reason: reason.trim(),
          contact: contact.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({ ok: true, text: data.message || "续期申请已提交" });
        setReason("");
        router.refresh();
      } else {
        setMsg({ ok: false, text: data.error || "提交失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg border border-primary/40 bg-primary-soft/30 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary-soft"
      >
        申请续期 / 重置次数
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mt-2 w-full max-w-md space-y-2 rounded-xl border border-line bg-bg p-3 text-xs"
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold text-ink">提交凭证续期 / 重置次数申请</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-muted hover:text-ink"
        >
          收起
        </button>
      </div>
      <textarea
        required
        rows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="请简要说明原因，例如：重装系统需要重新下载源码包"
        className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-primary focus:outline-none"
      />
      <input
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        placeholder="联系方式（选填，默认使用账号邮箱）"
        className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-primary focus:outline-none"
      />
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={busy || !reason.trim()}
          className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
        >
          {busy ? "提交中..." : "提交申请"}
        </button>
        {msg && (
          <span className={msg.ok ? "text-success" : "text-red-600"}>
            {msg.text}
          </span>
        )}
      </div>
    </form>
  );
}
