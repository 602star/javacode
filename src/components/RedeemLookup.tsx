"use client";

import { useState } from "react";
import Link from "next/link";
import CopyButton from "@/components/CopyButton";
import { formatFileSize } from "@/lib/delivery";

type LookupGrantItem = {
  projectId: string;
  projectTitle: string;
  valid: boolean;
  stateMessage: string;
  expiresAt: string | null;
  maxDownloads: number;
  files: Array<{ label: string; size?: number; downloadUrl: string | null }>;
  links: Array<{
    label: string;
    code: string | null;
    note: string | null;
    downloadUrl: string | null;
  }>;
  note: string | null;
  renewUrl: string | null;
};

type LookupOrderItem = {
  code: string;
  status: string;
  projectTitle: string;
  expiresAt: string | null;
  redeemUrl: string | null;
};

export default function RedeemLookup() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"code_email" | "order">("code_email");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<LookupGrantItem[] | null>(null);
  const [orders, setOrders] = useState<LookupOrderItem[] | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setItems(null);
    setOrders(null);

    if (mode === "code_email") {
      if (!code.trim()) {
        setError("请输入已兑换的兑换码");
        return;
      }
      if (!email.trim()) {
        setError("请输入兑换时填写的邮箱");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("请输入正确的邮箱格式");
        return;
      }
    } else {
      if (!orderNo.trim()) {
        setError("请输入外部发卡订单号");
        return;
      }
      if (orderNo.trim().length < 8) {
        setError("请输入完整的外部发卡订单号（至少 8 位）");
        return;
      }
    }

    setLoading(true);
    try {
      const res = await fetch("/api/redeem/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "order"
            ? { mode: "order", orderNo: orderNo.trim() }
            : { mode: "code_email", code: code.trim(), email: email.trim() }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "查询失败");
      } else if (data.mode === "order") {
        setOrders(data.orders || []);
      } else {
        setItems(data.items || []);
      }
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            🔍 已兑换过或买了发卡订单？自助找回下载入口
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            清缓存、换设备后未登录也可凭「兑换码+邮箱」或「发卡订单号」找回
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-soft hover:border-primary hover:text-primary"
        >
          {open ? "收起" : "展开找回"}
        </button>
      </div>

      {open && (
        <div className="mt-4 border-t border-line pt-4">
          <div role="tablist" aria-label="找回方式" className="flex gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "code_email"}
              onClick={() => {
                setMode("code_email");
                setError("");
                setItems(null);
                setOrders(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                mode === "code_email"
                  ? "bg-primary text-white"
                  : "border border-line text-ink-soft hover:border-primary"
              }`}
            >
              凭兑换码 + 邮箱找回下载
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "order"}
              onClick={() => {
                setMode("order");
                setError("");
                setItems(null);
                setOrders(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                mode === "order"
                  ? "bg-primary text-white"
                  : "border border-line text-ink-soft hover:border-primary"
              }`}
            >
              凭发卡订单号查码
            </button>
          </div>

          <form onSubmit={submit} noValidate className="mt-3 space-y-3">
            {mode === "code_email" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="已兑换的兑换码"
                  required
                  className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="兑换时填写的邮箱"
                  required
                  className="rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                />
              </div>
            ) : (
              <input
                value={orderNo}
                onChange={(e) => setOrderNo(e.target.value)}
                placeholder="输入完整的外部发卡订单号（至少 8 位）"
                required
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            )}
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {loading ? "查询中..." : "立即查询"}
            </button>
          </form>

          {error && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {error}
            </div>
          )}

          {orders && orders.length > 0 && (
            <div className="mt-3 space-y-2">
              {orders.map((o) => (
                <div
                  key={o.code}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-bg px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-ink">{o.projectTitle}</div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-ink-soft">
                      <span>{o.code}</span>
                      <CopyButton text={o.code} />
                    </div>
                  </div>
                  {o.redeemUrl ? (
                    <Link
                      href={`/redeem?code=${encodeURIComponent(o.code)}#redeem-form`}
                      onClick={() => {
                        document
                          .getElementById("redeem-form")
                          ?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                      className="rounded-md bg-primary px-3 py-1 font-semibold text-white hover:bg-primary-hover"
                    >
                      去兑换 →
                    </Link>
                  ) : (
                    <span className="rounded bg-line px-2 py-0.5 text-muted">
                      {o.status === "used" ? "已核销" : o.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {items && items.length > 0 && (
            <div className="mt-3 space-y-2.5">
              {items.map((it) => (
                <div
                  key={it.projectId}
                  className="rounded-xl border border-line bg-bg p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      📦 {it.projectTitle}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        it.valid
                          ? "bg-success/10 text-success"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {it.stateMessage}
                    </span>
                  </div>
                  {it.valid ? (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {it.files.map((f, idx) =>
                          f.downloadUrl ? (
                            <a
                              key={idx}
                              href={f.downloadUrl}
                              className="rounded-md bg-success px-2.5 py-1 font-semibold text-white hover:opacity-90"
                            >
                              ⬇ {f.label}
                              {f.size ? ` (${formatFileSize(f.size)})` : ""}
                            </a>
                          ) : null
                        )}
                      </div>
                      {it.links.map((l, idx) => (
                        <div key={idx} className="flex flex-wrap items-center gap-2">
                          {l.downloadUrl && (
                            <a
                              href={l.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded bg-primary px-2.5 py-1 font-semibold text-white hover:bg-primary-hover"
                            >
                              🔗 {l.label}
                            </a>
                          )}
                          {l.code && (
                            <span className="inline-flex items-center gap-1">
                              提取码：
                              <span className="font-mono font-semibold text-ink">
                                {l.code}
                              </span>
                              <CopyButton text={l.code} />
                            </span>
                          )}
                          {l.note && (
                            <span className="text-muted">{l.note}</span>
                          )}
                        </div>
                      ))}
                      {(it.expiresAt || it.maxDownloads > 0) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
                          {it.expiresAt && <span>有效期至 {it.expiresAt}</span>}
                          {it.maxDownloads > 0 && (
                            <span>每文件/渠道限下载 {it.maxDownloads} 次</span>
                          )}
                        </div>
                      )}
                      {it.note && (
                        <p className="whitespace-pre-line text-muted">{it.note}</p>
                      )}
                    </div>
                  ) : it.renewUrl ? (
                    <div className="mt-2">
                      <Link
                        href={it.renewUrl}
                        className="inline-block rounded-md bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
                      >
                        申请续期 / 重置次数 →
                      </Link>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
