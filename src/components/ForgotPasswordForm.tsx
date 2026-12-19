"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import CaptchaField, { type CaptchaValue } from "@/components/CaptchaField";

export default function ForgotPasswordForm({
  nextUrl,
}: {
  nextUrl?: string;
}) {
  const [email, setEmail] = useState("");
  const [captcha, setCaptcha] = useState<CaptchaValue>({
    enabled: true,
    token: "",
    code: "",
  });
  const [captchaRefresh, setCaptchaRefresh] = useState(0);
  const handleCaptchaChange = useCallback((v: CaptchaValue) => setCaptcha(v), []);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const safeNext =
    nextUrl && nextUrl.startsWith("/") && !nextUrl.startsWith("//")
      ? nextUrl
      : undefined;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/user/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          captchaToken: captcha.token,
          captchaCode: captcha.code,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setResult({
          ok: true,
          text: data.message || "重置邮件已发送，请查收邮箱。",
        });
        setCaptchaRefresh((n) => n + 1);
      } else {
        setResult({
          ok: false,
          text: data.error || "发送失败，请稍后重试",
        });
        setCaptchaRefresh((n) => n + 1);
      }
    } catch {
      setResult({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-8 rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="email"
            className="mb-2 block text-sm font-medium text-ink"
          >
            注册邮箱
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <CaptchaField
          refreshSignal={captchaRefresh}
          onChange={handleCaptchaChange}
        />

        <button
          type="submit"
          disabled={loading || !email.trim()}
          className="w-full rounded-lg bg-primary py-3 font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "发送中..." : "发送重置链接"}
        </button>
      </form>

      {result && (
        <div
          className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
            result.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {result.text}
        </div>
      )}

      <p className="mt-6 text-center text-sm text-muted">
        想起密码了？
        <Link
          href={safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login"}
          className="ml-1 text-primary hover:underline"
        >
          返回登录
        </Link>
      </p>
    </div>
  );
}
