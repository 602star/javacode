"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

function ResetForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      setResult({ ok: false, text: "缺少重置令牌，请从邮件中的完整链接进入。" });
      return;
    }
    if (newPassword !== confirmPassword) {
      setResult({ ok: false, text: "两次输入的密码不一致" });
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/user/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setResult({ ok: true, text: data.message || "密码已重置，请重新登录。" });
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setResult({ ok: false, text: data.error || "重置失败，请重新申请" });
      }
    } catch {
      setResult({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setLoading(false);
    }
  }

  const inputCls =
    "w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  return (
    <div className="mt-8 rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
      {!token ? (
        <div className="text-center text-sm text-red-600">
          重置链接无效或缺少参数，请重新
          <Link href="/forgot-password" className="mx-1 text-primary underline">
            申请重置密码
          </Link>
          。
        </div>
      ) : result?.ok ? null : (
        <form method="post" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="newPassword" className="mb-2 block text-sm font-medium text-ink">
              新密码
            </label>
            <input
              id="newPassword"
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="至少 6 位"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="confirmPassword" className="mb-2 block text-sm font-medium text-ink">
              确认新密码
            </label>
            <input
              id="confirmPassword"
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="再次输入新密码"
              className={inputCls}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-primary py-3 font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            {loading ? "提交中..." : "确认重置密码"}
          </button>
        </form>
      )}

      {result && (
        <div
          className={`${result.ok ? "" : "mt-4 "}rounded-lg border px-4 py-3 text-sm ${
            result.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {result.text}
          {result.ok && (
            <div className="mt-2">
              <Link
                href="/login"
                className="inline-block rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
              >
                前往登录 →
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <div className="text-center">
        <h1 className="font-display text-3xl font-semibold text-ink">
          设置新密码
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          请输入新的登录密码，设置后旧设备登录状态将自动失效。
        </p>
      </div>
      <Suspense fallback={<div className="mt-8 h-48 animate-pulse rounded-2xl bg-line" />}>
        <ResetForm />
      </Suspense>
    </div>
  );
}
