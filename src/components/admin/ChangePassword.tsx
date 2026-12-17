"use client";

import { useState } from "react";

export default function ChangePassword() {
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (newPassword !== confirm) {
      setMsg({ ok: false, text: "两次输入的新密码不一致" });
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({ ok: true, text: "密码修改成功，当前会话已保持有效，其他设备登录已自动失效" });
        setOldPassword("");
        setNewPassword("");
        setConfirm("");
      } else {
        setMsg({ ok: false, text: data.error || "修改失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <h2 className="font-display text-lg font-semibold text-ink">🔒 修改密码</h2>
      <form method="post" onSubmit={submit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="cp-old" className="mb-1 block text-sm text-ink-soft">
            原密码
          </label>
          <input
            id="cp-old"
            type="password"
            autoComplete="current-password"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="cp-new" className="mb-1 block text-sm text-ink-soft">
              新密码（至少 6 位）
            </label>
            <input
              id="cp-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="cp-confirm" className="mb-1 block text-sm text-ink-soft">
              确认新密码
            </label>
            <input
              id="cp-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-primary focus:outline-none"
            />
          </div>
        </div>
        {msg && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-sm ${
              msg.ok
                ? "border-success/30 bg-success/10 text-success"
                : "border-red-200 bg-red-50 text-red-600"
            }`}
          >
            {msg.text}
          </div>
        )}
        <button
          type="submit"
          disabled={loading || !oldPassword || newPassword.length < 6}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
        >
          {loading ? "提交中..." : "确认修改"}
        </button>
      </form>
    </div>
  );
}
