"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import CaptchaField, { type CaptchaValue } from "@/components/CaptchaField";

export default function LoginForm({
  siteName = "源仓",
  siteLogoText = "源",
}: {
  siteName?: string;
  siteLogoText?: string;
} = {}) {
  // 用 ref 读取真实 DOM 值，而不是只依赖 React state：
  // 浏览器的密码管理器 / 自动填充会直接写入 DOM 且不一定派发 input 事件，
  // 若按钮的可用性只看 state，就会出现「输入框有内容但按钮点不动」。
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [captcha, setCaptcha] = useState<CaptchaValue>({
    enabled: true,
    token: "",
    code: "",
  });
  const [captchaRefresh, setCaptchaRefresh] = useState(0);
  const handleCaptchaChange = useCallback((v: CaptchaValue) => setCaptcha(v), []);
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const username = usernameRef.current?.value.trim() ?? "";
    const password = passwordRef.current?.value ?? "";

    if (!username || !password) {
      setError("请输入用户名和密码");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          captchaToken: captcha.token,
          captchaCode: captcha.code,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        router.push("/admin");
        router.refresh();
      } else {
        setError(data.error || "登录失败");
        setCaptchaRefresh((n) => n + 1);
      }
    } catch {
      setError("网络错误，请稍后重试");
      setCaptchaRefresh((n) => n + 1);
    } finally {
      setLoading(false);
    }
  }

  const inputCls =
    "w-full rounded-lg border border-line bg-bg px-4 py-2.5 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <div className="text-center">
          <Image
            src="/logo.png"
            alt={siteName || siteLogoText || "源仓"}
            width={48}
            height={48}
            className="mx-auto h-12 w-12 rounded-xl shadow-sm"
            priority
          />
          <h1 className="mt-4 font-display text-xl font-semibold text-ink">
            后台管理登录
          </h1>
          <p className="mt-1 text-sm text-muted">
            {siteName || "源仓"} · 管理后台
          </p>
        </div>

        <form method="post" onSubmit={handleSubmit} className="mt-8 space-y-4">
          <div>
            <label htmlFor="username" className="mb-1.5 block text-sm font-medium text-ink">
              用户名
            </label>
            <input
              id="username"
              name="username"
              type="text"
              ref={usernameRef}
              defaultValue=""
              autoComplete="username"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink">
              密码
            </label>
            <input
              id="password"
              name="password"
              type="password"
              ref={passwordRef}
              defaultValue=""
              autoComplete="current-password"
              className={inputCls}
            />
          </div>

          <CaptchaField
            compact
            refreshSignal={captchaRefresh}
            onChange={handleCaptchaChange}
          />

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !hydrated}
            className="w-full rounded-lg bg-primary py-2.5 font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "登录中..." : "登录"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-muted">
          首次启动空库默认账号为 admin / admin（也可通过 ADMIN_INITIAL_PASSWORD 指定），登录后请及时修改密码
        </p>
      </div>
    </div>
  );
}
