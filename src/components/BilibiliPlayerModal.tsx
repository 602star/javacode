"use client";

import { useEffect, useState } from "react";
import { parseVideoSource } from "@/lib/video";

export default function BilibiliPlayerModal({
  videoId,
  title,
  buttonLabel = "▶ 观看配套视频",
  buttonClassName,
}: {
  videoId: string;
  title: string;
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

  const source = parseVideoSource(videoId);
  if (!source) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          buttonClassName ??
          "block w-full rounded-xl border border-line px-6 py-3 text-center font-semibold text-ink transition-colors hover:border-primary hover:text-primary"
        }
      >
        {buttonLabel}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="配套视频预览"
        >
          <div
            className="w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="truncate text-sm font-semibold text-ink">
                {title || "项目"} · 配套视频
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {source.kind === "bilibili" ? (
                  <a
                    href={source.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    去 B 站观看 ↗
                  </a>
                ) : (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    新窗口打开 ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="关闭"
                  className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-bg hover:text-ink"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="aspect-video w-full bg-black">
              {source.kind === "bilibili" ? (
                <iframe
                  src={source.embedUrl}
                  title={`${title} 配套视频`}
                  className="h-full w-full border-0"
                  allowFullScreen
                  sandbox="allow-top-navigation-by-user-activation allow-same-origin allow-forms allow-scripts allow-popups"
                />
              ) : (
                <video
                  src={source.url}
                  controls
                  playsInline
                  preload="metadata"
                  className="h-full w-full"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
