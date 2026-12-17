"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function IssueReportButton({
  grantId,
  showAccountLink = false,
}: {
  grantId: number;
  showAccountLink?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [issueType, setIssueType] = useState("broken_link");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/user/issue-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grantId, issueType, description }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg(data.message || "已提交反馈，管理员将尽快处理");
        setDescription("");
        router.refresh();
      } else {
        setErr(data.error || "提交失败");
      }
    } catch {
      setErr("网络错误，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setErr("");
          setMsg("");
        }}
        className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-amber-400 hover:text-amber-700"
      >
        🚩 反馈失效/报错
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="反馈交付失效或报错"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-ink">
                🚩 反馈交付失效 / 报错
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭弹窗"
                className="rounded px-1.5 py-0.5 text-sm text-muted hover:bg-bg hover:text-ink"
              >
                ✕
              </button>
            </div>

            {msg ? (
              <div className="mt-4 space-y-3 text-sm">
                <div className="rounded-xl border border-success/30 bg-success/5 p-3 text-xs text-success">
                  <p>✅ {msg}</p>
                  {showAccountLink && (
                    <Link
                      href="/account"
                      onClick={() => setOpen(false)}
                      className="mt-2 inline-block font-semibold text-primary hover:underline"
                    >
                      前往个人中心查看处理进度 →
                    </Link>
                  )}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
                  >
                    完成
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-4 space-y-3 text-xs">
                <select
                  value={issueType}
                  onChange={(e) => setIssueType(e.target.value)}
                  aria-label="问题类型"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink focus:border-primary focus:outline-none"
                >
                  <option value="broken_link">下载/网盘链接失效</option>
                  <option value="extract_code">提取码错误或文件缺失</option>
                  <option value="run_error">源码运行或环境配置报错</option>
                  <option value="other">其他售后问题</option>
                </select>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  required
                  minLength={4}
                  maxLength={500}
                  placeholder="简述遇到的问题（如哪个网盘失效、报错信息等）"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink focus:border-primary focus:outline-none"
                />
                {err && <div className="text-red-600">{err}</div>}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg border border-line px-3 py-1.5 text-muted hover:text-ink"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-primary px-4 py-1.5 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                  >
                    {busy ? "提交中..." : "提交给管理员"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
