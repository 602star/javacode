"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CaptchaField, { type CaptchaValue } from "@/components/CaptchaField";

export default function AuthForm({
  mode,
  nextUrl,
}: {
  mode: "login" | "register";
  nextUrl?: string;
}) {
  const router = useRouter();
  const isRegister = mode === "register";
  const safeNext =
    nextUrl && nextUrl.startsWith("/") && !nextUrl.startsWith("//")
      ? nextUrl
      : "/account";

  // 用 ref 读取真实 DOM 值：浏览器自动填充不会派发 input 事件，
  // 只看 state 会让提交按钮一直处于不可用状态。
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const nicknameRef = useRef<HTMLInputElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);

  const [captcha, setCaptcha] = useState<CaptchaValue>({
    enabled: true,
    token: "",
    code: "",
  });
  const [captchaRefresh, setCaptchaRefresh] = useState(0);
  const handleCaptchaChange = useCallback((v: CaptchaValue) => setCaptcha(v), []);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const email = emailRef.current?.value.trim() ?? "";
    const password = passwordRef.current?.value ?? "";
    const nickname = nicknameRef.current?.value ?? "";
    const website = honeypotRef.current?.value ?? "";

    try {
      const res = await fetch(`/api/user/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRegister
            ? {
                email,
                password,
                nickname,
                website,
                captchaToken: captcha.token,
                captchaCode: captcha.code,
              }
            : {
                email,
                password,
                captchaToken: captcha.token,
                captchaCode: captcha.code,
              }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        router.push(safeNext);
        router.refresh();
      } else {
        setError(data.error || "操作失败，请重试");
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
    "w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  return (
    <div className="mx-auto w-full max-w-md">
      <form method="post" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="email" className="mb-2 block text-sm font-medium text-ink">
            邮箱
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            ref={emailRef}
            defaultValue=""
            placeholder="you@example.com"
            className={inputCls}
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <label
              htmlFor="password"
              className="block text-sm font-medium text-ink"
            >
              密码
            </label>
            {!isRegister && (
              <Link
                href={
                  nextUrl
                    ? `/forgot-password?next=${encodeURIComponent(safeNext)}`
                    : "/forgot-password"
                }
                className="text-xs text-primary hover:underline"
              >
                忘记密码？
              </Link>
            )}
          </div>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={isRegister ? 6 : undefined}
            ref={passwordRef}
            defaultValue=""
            placeholder={isRegister ? "至少 6 位" : "请输入密码"}
            className={inputCls}
          />
        </div>

        {isRegister && (
          <>
            <div>
              <label
                htmlFor="nickname"
                className="mb-2 block text-sm font-medium text-ink"
              >
                昵称 <span className="font-normal text-muted">（选填）</span>
              </label>
              <input
                id="nickname"
                name="nickname"
                type="text"
                ref={nicknameRef}
                defaultValue=""
                placeholder="怎么称呼你"
                className={inputCls}
              />
            </div>
            {/* 隐藏蜜罐字段，拦截自动填表脚本 */}
            <input
              type="text"
              name="website"
              ref={honeypotRef}
              defaultValue=""
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="hidden"
            />
          </>
        )}

        <CaptchaField
          refreshSignal={captchaRefresh}
          onChange={handleCaptchaChange}
        />

        <button
          type="submit"
          disabled={loading || !hydrated}
          className="w-full rounded-lg bg-primary py-3 font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "处理中..." : isRegister ? "注册并登录" : "登录"}
        </button>
      </form>

      {error && (
        <div className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </div>
      )}

      <p className="mt-6 text-center text-sm text-muted">
        {isRegister ? (
          <>
            已有账号？
            <Link
              href={nextUrl ? `/login?next=${encodeURIComponent(safeNext)}` : "/login"}
              className="text-primary hover:underline"
            >
              去登录
            </Link>
          </>
        ) : (
          <>
            还没有账号？
            <Link
              href={nextUrl ? `/register?next=${encodeURIComponent(safeNext)}` : "/register"}
              className="text-primary hover:underline"
            >
              注册
            </Link>
          </>
        )}
      </p>

      <p className="mt-4 text-center text-xs text-muted leading-relaxed">
        注册后兑换记录将与账号绑定，换设备、清缓存都不会丢失。
      </p>
    </div>
  );
}
