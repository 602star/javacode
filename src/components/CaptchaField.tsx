"use client";

import { useCallback, useEffect, useState } from "react";

export type CaptchaValue = {
  enabled: boolean;
  token: string;
  code: string;
};

export default function CaptchaField({
  refreshSignal = 0,
  onChange,
  compact = false,
}: {
  /** 父组件在提交失败后递增该值，自动刷新验证码并清空输入 */
  refreshSignal?: number;
  onChange: (val: CaptchaValue) => void;
  compact?: boolean;
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [token, setToken] = useState("");
  const [svgDataUrl, setSvgDataUrl] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);

  const loadCaptcha = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/captcha", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      const isEn = Boolean(data.enabled);
      setEnabled(isEn);
      setToken(data.token || "");
      setSvgDataUrl(data.svgDataUrl || "");
      setCode("");
      onChange({ enabled: isEn, token: data.token || "", code: "" });
    } catch {
      // 网络波动时保持原状
    } finally {
      setLoading(false);
    }
  }, [onChange]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/captcha", { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        const isEn = Boolean(data.enabled);
        setEnabled(isEn);
        setToken(data.token || "");
        setSvgDataUrl(data.svgDataUrl || "");
        setCode("");
        onChange({ enabled: isEn, token: data.token || "", code: "" });
      } catch {
        // 网络波动时保持原状
      }
    })();
    return () => {
      active = false;
    };
  }, [onChange, refreshSignal]);

  if (enabled === false) return null;

  return (
    <div>
      <label
        htmlFor="captcha-code"
        className={
          compact
            ? "mb-1.5 block text-sm font-medium text-ink"
            : "mb-2 block text-sm font-medium text-ink"
        }
      >
        图形验证码
      </label>
      <div className="flex items-center gap-2.5">
        <input
          id="captcha-code"
          name="captchaCode"
          type="text"
          required
          maxLength={6}
          autoComplete="off"
          value={code}
          onChange={(e) => {
            const v = e.target.value;
            setCode(v);
            onChange({ enabled: true, token, code: v });
          }}
          placeholder="输入右侧 4 位字符"
          className={
            compact
              ? "min-w-0 flex-1 rounded-lg border border-line bg-bg px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-ink placeholder:font-sans placeholder:tracking-normal placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              : "min-w-0 flex-1 rounded-lg border border-line bg-surface px-4 py-3 font-mono text-sm uppercase tracking-widest text-ink placeholder:font-sans placeholder:tracking-normal placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          }
        />
        <button
          type="button"
          onClick={() => void loadCaptcha()}
          disabled={loading}
          title="点击刷新验证码"
          className="shrink-0 overflow-hidden rounded-lg border border-line bg-bg transition-opacity hover:opacity-85 disabled:opacity-50"
        >
          {svgDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={svgDataUrl}
              alt="点击刷新验证码"
              width={132}
              height={44}
              className="block h-[44px] w-[132px]"
            />
          ) : (
            <span className="flex h-[44px] w-[132px] items-center justify-center text-xs text-muted">
              加载中...
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
