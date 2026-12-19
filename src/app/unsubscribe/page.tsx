"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

function UnsubscribeContent() {
  const sp = useSearchParams();
  const email = (sp.get("email") || "").trim();
  const token = (sp.get("token") || "").trim();

  const missingParams = !email || !token;
  const [loading, setLoading] = useState(!missingParams);
  const [busy, setBusy] = useState(false);
  const [unsubscribed, setUnsubscribed] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(
    missingParams ? "退订链接缺少必要参数，请通过邮件底部的退订链接访问。" : ""
  );

  useEffect(() => {
    if (missingParams) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`
        );
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setErr(data.error || "退订链接无效");
        } else {
          setUnsubscribed(Boolean(data.unsubscribed));
        }
      } catch {
        if (active) setErr("网络错误，请稍后重试");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [email, token, missingParams]);

  async function submit(action: "unsubscribe" | "resubscribe") {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, token, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setUnsubscribed(Boolean(data.unsubscribed));
        setMsg(data.message || "操作成功");
      } else {
        setErr(data.error || "操作失败");
      }
    } catch {
      setErr("网络错误，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center justify-center px-4 py-12">
      <div className="w-full rounded-2xl border border-line bg-surface p-6 shadow-sm">
        <h1 className="font-display text-xl font-semibold text-ink">邮件订阅偏好</h1>
        {loading ? (
          <p className="mt-4 text-sm text-muted">正在验证链接...</p>
        ) : err ? (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
            {err}
          </div>
        ) : (
          <>
            <p className="mt-3 text-sm text-ink-soft">
              邮箱 <span className="font-mono font-medium text-ink">{email}</span> 当前状态：
              <strong className={unsubscribed ? "ml-1 text-amber-700" : "ml-1 text-emerald-700"}>
                {unsubscribed ? "已退订营销/更新通知" : "正常接收通知"}
              </strong>
            </p>
            <p className="mt-2 text-xs text-muted">
              说明：退订仅停止活动推广与群发通知；兑换交付、找回密码等重要系统事务邮件仍会正常送达。
            </p>

            {msg && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
                {msg}
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              {unsubscribed ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit("resubscribe")}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
                >
                  {busy ? "处理中..." : "重新订阅通知"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit("unsubscribe")}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
                >
                  {busy ? "处理中..." : "确认一键退订"}
                </button>
              )}
              <Link
                href="/"
                className="rounded-lg border border-line bg-bg px-4 py-2 text-sm text-ink-soft hover:border-primary hover:text-primary"
              >
                返回首页
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-muted">加载中...</div>}>
      <UnsubscribeContent />
    </Suspense>
  );
}
