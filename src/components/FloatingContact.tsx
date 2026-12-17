"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export default function FloatingContact({
  enabled,
  wechatQr,
  groupQr,
  contactText,
}: {
  enabled: boolean;
  wechatQr?: string;
  groupQr?: string;
  contactText?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("touchstart", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!enabled) return null;

  return (
    <div
      ref={containerRef}
      className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-40 flex flex-col items-end sm:bottom-6 sm:right-5"
    >
      {open && (
        <div className="mb-3 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-4 text-ink shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">💬 咨询 / 获取兑换码</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="关闭客服浮层"
              className="rounded p-1 text-xs text-muted hover:bg-bg hover:text-ink"
            >
              ✕
            </button>
          </div>
          {contactText && (
            <p className="mt-1 text-xs text-muted">{contactText}</p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-line bg-bg p-2 text-center">
              {wechatQr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={wechatQr}
                  alt="微信二维码"
                  className="mx-auto aspect-square w-24 rounded object-cover"
                />
              ) : (
                <div className="mx-auto flex aspect-square w-24 items-center justify-center rounded bg-surface font-display text-xl text-muted">
                  微
                </div>
              )}
              <div className="mt-1 text-[11px] font-medium text-ink">客服微信</div>
            </div>
            <div className="rounded-xl border border-line bg-bg p-2 text-center">
              {groupQr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={groupQr}
                  alt="交流群二维码"
                  className="mx-auto aspect-square w-24 rounded object-cover"
                />
              ) : (
                <div className="mx-auto flex aspect-square w-24 items-center justify-center rounded bg-surface font-display text-xl text-muted">
                  群
                </div>
              )}
              <div className="mt-1 text-[11px] font-medium text-ink">交流群</div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-xs">
            <Link
              href="/redeem"
              onClick={() => setOpen(false)}
              className="font-medium text-primary hover:underline"
            >
              🎟️ 去兑换码页
            </Link>
            <Link
              href="/#custom"
              onClick={() => setOpen(false)}
              className="text-ink-soft hover:text-primary hover:underline"
            >
              定制服务 →
            </Link>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="打开客服咨询"
        aria-expanded={open}
        className="flex h-10 w-10 items-center justify-center gap-1.5 rounded-full bg-primary text-sm font-semibold text-white shadow-lg transition-transform hover:scale-105 hover:bg-primary-hover sm:h-11 sm:w-auto sm:px-4"
      >
        <span>💬</span>
        <span className="hidden sm:inline">客服</span>
      </button>
    </div>
  );
}
