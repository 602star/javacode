"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

export default function LoginForm({
  siteName = "青戈技术小栈",
  siteLogoText = "青",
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
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        router.push("/admin");
        router.refresh();
      } else {
        setError(data.error || "登录失败");
      }
    } catch {
      setError("网络错误，请稍后重试");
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
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-xl font-bold text-white">
            {siteLogoText || "青"}
          </span>
          <h1 className="mt-4 font-display text-xl font-semibold text-ink">
            后台管理登录
          </h1>
          <p className="mt-1 text-sm text-muted">
            {siteName || "青戈技术小栈"} · 管理后台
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
          首次启动空库时，初始超管口令由 ADMIN_INITIAL_PASSWORD 指定或随机生成并打印在服务端日志中
        </p>
      </div>
    </div>
  );
}
