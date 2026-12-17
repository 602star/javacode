"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function PurchaseGuideModal({
  projectId,
  projectTitle,
  price,
  purchaseUrl,
  wechatQr,
  groupQr,
  contactText,
}: {
  projectId: string;
  projectTitle: string;
  price?: string;
  purchaseUrl?: string;
  wechatQr?: string;
  groupQr?: string;
  contactText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const consultSnippet = `你好，我想获取项目「${projectTitle}」（编号：${projectId}${price ? `，标价：${price}` : ""}）的兑换码`;

  async function copyInfo() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(consultSnippet);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = consultSnippet;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block w-full rounded-xl bg-primary px-6 py-3 text-center font-semibold text-white transition-colors hover:bg-primary-hover"
      >
        {price ? `🛒 获取兑换码（${price}）` : "🛒 获取兑换码 / 立即购买"}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="获取兑换码"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-ink">
                  获取「{projectTitle}」
                </h3>
                {price && (
                  <p className="mt-0.5 text-sm font-semibold text-primary">
                    {price}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg hover:text-ink"
              >
                ✕
              </button>
            </div>

            {purchaseUrl && (
              <div className="mt-4 rounded-xl border border-primary/30 bg-primary-soft/30 p-3.5">
                <div className="text-xs font-medium text-ink">
                  ⚡ 方式一：自助下单（推荐，自动发码）
                </div>
                <p className="mt-1 text-xs text-ink-soft">
                  前往合作发卡平台完成支付后，将收到兑换码；回到本站输入兑换码即可立即下载。
                </p>
                <a
                  href={purchaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 block rounded-lg bg-primary px-4 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
                >
                  前往下单获取兑换码 ↗
                </a>
              </div>
            )}

            <div className="mt-4 rounded-xl border border-line bg-bg p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">
                  💬 {purchaseUrl ? "方式二：" : ""}联系客服获取兑换码
                </span>
                <button
                  type="button"
                  onClick={copyInfo}
                  className="rounded-md border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-primary hover:border-primary"
                >
                  {copied ? "✓ 已复制项目信息" : "复制项目信息"}
                </button>
              </div>
              {contactText && (
                <p className="mt-1 text-xs text-muted">{contactText}</p>
              )}

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-line bg-surface p-2.5 text-center">
                  {wechatQr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={wechatQr}
                      alt="微信二维码"
                      className="mx-auto aspect-square w-28 rounded object-cover"
                    />
                  ) : (
                    <div className="mx-auto flex aspect-square w-28 items-center justify-center rounded bg-bg font-display text-2xl text-muted">
                      微
                    </div>
                  )}
                  <div className="mt-1.5 text-[11px] font-medium text-ink">
                    客服微信
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surface p-2.5 text-center">
                  {groupQr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={groupQr}
                      alt="交流群二维码"
                      className="mx-auto aspect-square w-28 rounded object-cover"
                    />
                  ) : (
                    <div className="mx-auto flex aspect-square w-28 items-center justify-center rounded bg-bg font-display text-2xl text-muted">
                      群
                    </div>
                  )}
                  <div className="mt-1.5 text-[11px] font-medium text-ink">
                    交流群
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs">
              <span className="text-muted">已经拿到兑换码？</span>
              <Link
                href="/redeem"
                className="font-semibold text-primary hover:underline"
              >
                立即去兑换 →
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
