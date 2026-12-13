"use client";

import { useState } from "react";
import Link from "next/link";
import CopyButton from "@/components/CopyButton";

type RedeemDelivery = {
  configured: boolean;
  hosted: boolean;
  code: string | null;
  note: string | null;
  downloadUrl: string | null;
  expiresAt: string | null;
  maxDownloads: number;
};

type RedeemResult = {
  ok: boolean;
  message: string;
  alreadyOwned?: boolean;
  projectId?: string;
  projectTitle?: string;
  projectUrl?: string | null;
  downloadUrl?: string | null;
  delivery?: RedeemDelivery | null;
  mailStatus?: "sent" | "failed" | "skipped" | "none";
  boundToAccount?: boolean;
};

export default function RedeemForm({
  initialEmail = "",
}: {
  initialEmail?: string;
}) {
  const [code, setCode] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RedeemResult | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, email }),
      });
      const data = await res.json();
      setResult(data);
    } catch {
      setResult({ ok: false, message: "网络错误，请稍后重试" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="code"
            className="mb-2 block text-sm font-medium text-ink"
          >
            兑换码
          </label>
          <input
            id="code"
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="例如 CN-XXXX-XXXX-XXXX"
            className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="mb-2 block text-sm font-medium text-ink"
          >
            邮箱 <span className="font-normal text-muted">（选填）</span>
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="用于接收交付信息副本"
            className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !code.trim()}
          className="w-full rounded-lg bg-primary py-3 font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "兑换中..." : "立即兑换"}
        </button>
      </form>

      {/* 结果提示 */}
      {result && (
        <div
          className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
            result.ok
              ? "border-success/30 bg-success/10 text-success"
              : "border-red-300 bg-red-50 text-red-600"
          }`}
        >
          {result.message}

          {result.ok && result.projectTitle && (
            <div className="mt-2 space-y-2">
              <div className="font-medium">
                {result.alreadyOwned ? "已找回：" : "已解锁："}
                {result.projectTitle}
              </div>

              {result.delivery?.configured ? (
                <div className="rounded-md bg-surface px-3 py-2 text-ink-soft">
                  {result.delivery.downloadUrl && (
                    <a
                      href={result.delivery.downloadUrl}
                      className="inline-block rounded-md bg-success px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:opacity-90"
                    >
                      ⬇ 下载交付内容
                      {result.delivery.hosted ? "" : " / 打开网盘地址"}
                    </a>
                  )}

                  {(result.delivery.expiresAt ||
                    result.delivery.maxDownloads > 0) && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {result.delivery.expiresAt && (
                        <span>有效期至 {result.delivery.expiresAt}</span>
                      )}
                      {result.delivery.maxDownloads > 0 && (
                        <span>限下载 {result.delivery.maxDownloads} 次</span>
                      )}
                    </div>
                  )}

                  {result.delivery.code && (
                    <div className="mt-2 flex items-center gap-2 text-xs">
                      <span>
                        提取码：
                        <span className="font-mono font-semibold text-ink">
                          {result.delivery.code}
                        </span>
                      </span>
                      <CopyButton text={result.delivery.code} />
                    </div>
                  )}
                  {result.delivery.note && (
                    <div className="mt-1 whitespace-pre-line text-xs">
                      {result.delivery.note}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs">
                  {result.alreadyOwned
                    ? "该项目的下载凭证已失效，请联系管理员重新发放。"
                    : "该项目暂未配置在线交付内容，请留意管理员通知。"}
                </div>
              )}

              {result.mailStatus === "sent" && (
                <div className="text-xs">交付信息已发送至你的邮箱。</div>
              )}
              {result.mailStatus === "skipped" && (
                <div className="text-xs">
                  邮件服务未配置，交付信息仅在此页展示。
                </div>
              )}
              {result.mailStatus === "failed" && (
                <div className="text-xs">
                  邮件发送失败，请直接使用上方交付信息。
                </div>
              )}

              {result.boundToAccount && (
                <div className="text-xs text-success">
                  已绑定到你的账号，可在
                  <Link href="/account" className="mx-0.5 underline">
                    我的兑换
                  </Link>
                  跨设备查看。
                </div>
              )}
              {!result.boundToAccount && result.ok && !result.alreadyOwned && (
                <div className="text-xs">
                  <Link href="/register" className="underline">
                    注册账号
                  </Link>
                  后兑换记录可跨设备找回，不怕清缓存。
                </div>
              )}

              {result.projectUrl && (
                <Link
                  href={result.projectUrl}
                  className="inline-block rounded-md border border-success/40 px-3 py-1.5 text-xs font-semibold text-success hover:bg-success/10"
                >
                  查看项目页 →
                </Link>
              )}
            </div>
          )}
        </div>
      )}

      {/* 提示 */}
      <p className="mt-6 text-center text-xs text-muted">
        兑换码由第三方平台购买获得。兑换成功后即可下载交付内容；
        填写邮箱可同时收到一份副本。
      </p>
    </div>
  );
}
