"use client";

import { useEffect, useState } from "react";
import { isVideoUrl } from "@/lib/video";

export default function ProjectGallery({
  images,
  title,
}: {
  images: string[];
  title: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveIndex(null);
      else if (e.key === "ArrowLeft") {
        setActiveIndex((i) =>
          i === null ? null : (i - 1 + images.length) % images.length
        );
      } else if (e.key === "ArrowRight") {
        setActiveIndex((i) => (i === null ? null : (i + 1) % images.length));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIndex, images.length]);

  if (images.length === 0) return null;

  return (
    <>
      <div className="mt-3 grid grid-cols-3 gap-2.5 sm:mt-4 sm:gap-3">
        {images.map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            onClick={() => setActiveIndex(i)}
            className="group overflow-hidden rounded-xl border border-line bg-surface text-left focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            {isVideoUrl(src) ? (
              <div className="relative aspect-[16/10] w-full bg-black">
                <video
                  src={src}
                  preload="metadata"
                  muted
                  playsInline
                  aria-label={`${title} 演示视频 ${i + 1}`}
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-lg text-white shadow-lg transition-transform group-hover:scale-110">
                    ▶
                  </span>
                </span>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt={`${title} 截图 ${i + 1}`}
                className="aspect-[16/10] w-full object-cover transition-transform duration-300 group-hover:scale-105"
                loading="lazy"
              />
            )}
          </button>
        ))}
      </div>

      {activeIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
          onClick={() => setActiveIndex(null)}
          role="dialog"
          aria-modal="true"
          aria-label="项目截图预览"
        >
          <button
            type="button"
            onClick={() => setActiveIndex(null)}
            aria-label="关闭预览"
            className="absolute right-4 top-4 z-10 rounded-full border border-white/20 bg-black/65 px-3.5 py-1.5 text-sm font-medium text-white shadow-lg backdrop-blur-xs transition-colors hover:bg-black/85"
          >
            ✕ 关闭
          </button>

          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIndex((activeIndex - 1 + images.length) % images.length);
                }}
                aria-label="上一张"
                className="absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/65 text-xl font-medium text-white shadow-lg backdrop-blur-xs transition-colors hover:bg-black/85 sm:left-6 sm:h-11 sm:w-11"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIndex((activeIndex + 1) % images.length);
                }}
                aria-label="下一张"
                className="absolute right-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/65 text-xl font-medium text-white shadow-lg backdrop-blur-xs transition-colors hover:bg-black/85 sm:right-6 sm:h-11 sm:w-11"
              >
                ›
              </button>
            </>
          )}

          <div
            className="flex max-h-[88vh] max-w-5xl flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {isVideoUrl(images[activeIndex]) ? (
              <video
                key={images[activeIndex]}
                src={images[activeIndex]}
                controls
                autoPlay
                playsInline
                preload="metadata"
                className="max-h-[80vh] w-auto max-w-full rounded-xl bg-black shadow-2xl"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={images[activeIndex]}
                alt={`${title} 截图 ${activeIndex + 1}`}
                className="max-h-[80vh] w-auto max-w-full rounded-xl object-contain shadow-2xl"
              />
            )}
            <div className="mt-3 flex items-center gap-4 text-xs text-white/80">
              <span>
                {activeIndex + 1} / {images.length}
              </span>
              <a
                href={images[activeIndex]}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-white"
              >
                {isVideoUrl(images[activeIndex]) ? "在新标签打开视频" : "在新标签打开原图"}
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
