"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function ConsultModal({
  wechatQr,
  groupQr,
  contactText,
  bilibiliUrl,
  buttonLabel = "立即咨询",
  buttonClassName,
}: {
  wechatQr?: string;
  groupQr?: string;
  contactText?: string;
  bilibiliUrl?: string;
  buttonLabel?: string;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          buttonClassName ||
          "mt-6 inline-block rounded-lg bg-white px-6 py-3 text-base font-semibold text-primary transition-transform hover:-translate-y-0.5"
        }
      >
        {buttonLabel}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="联系咨询"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold text-ink">
                联系与定制咨询
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg hover:text-ink"
              >
                ✕
              </button>
            </div>

            {contactText && (
              <p className="mt-2 text-sm text-ink-soft">{contactText}</p>
            )}

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-bg p-3 text-center">
                {wechatQr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={wechatQr}
                    alt="微信二维码"
                    className="mx-auto aspect-square w-36 rounded-lg object-cover"
                  />
                ) : (
                  <div className="mx-auto flex aspect-square w-36 items-center justify-center rounded-lg bg-surface font-display text-3xl text-muted">
                    微
                  </div>
                )}
                <div className="mt-2 text-xs font-medium text-ink">
                  添加微信咨询
                </div>
              </div>

              <div className="rounded-xl border border-line bg-bg p-3 text-center">
                {groupQr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={groupQr}
                    alt="粉丝群二维码"
                    className="mx-auto aspect-square w-36 rounded-lg object-cover"
                  />
                ) : (
                  <div className="mx-auto flex aspect-square w-36 items-center justify-center rounded-lg bg-surface font-display text-3xl text-muted">
                    群
                  </div>
                )}
                <div className="mt-2 text-xs font-medium text-ink">
                  加入交流群
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-xs text-muted">
              <Link
                href="/redeem"
                onClick={() => setOpen(false)}
                className="font-medium text-primary hover:underline"
              >
                已有兑换码？可直接前往兑换页获取源码 →
              </Link>
              {bilibiliUrl && (
                <a
                  href={bilibiliUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary hover:underline"
                >
                  B 站主页 →
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
