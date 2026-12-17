"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function IssueReportButton({ grantId }: { grantId: number }) {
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
        setMsg(data.message || "已提交反馈");
        setDescription("");
        setOpen(false);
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
    <div className="inline-block">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setErr("");
        }}
        className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-amber-400 hover:text-amber-700"
      >
        🚩 反馈失效/报错
      </button>

      {msg && <div className="mt-1.5 text-xs text-success">{msg}</div>}

      {open && (
        <form
          onSubmit={submit}
          className="mt-2 w-full max-w-md space-y-2 rounded-xl border border-line bg-bg p-3 text-xs"
        >
          <select
            value={issueType}
            onChange={(e) => setIssueType(e.target.value)}
            aria-label="问题类型"
            className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink"
          >
            <option value="broken_link">下载/网盘链接失效</option>
            <option value="extract_code">提取码错误或文件缺失</option>
            <option value="run_error">源码运行或环境配置报错</option>
            <option value="other">其他售后问题</option>
          </select>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            required
            minLength={4}
            maxLength={500}
            placeholder="简述遇到的问题（如哪个网盘失效、报错信息等）"
            className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink"
          />
          {err && <div className="text-red-600">{err}</div>}
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-primary px-3 py-1 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? "提交中..." : "提交给管理员"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-muted hover:text-ink"
            >
              取消
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
