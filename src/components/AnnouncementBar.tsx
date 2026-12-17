"use client";

import { useState } from "react";
import Link from "next/link";

export default function AnnouncementBar({
  enabled,
  text,
  link,
}: {
  enabled: boolean;
  text: string;
  link?: string;
}) {
  const [dismissed, setDismissed] = useState(false);

  if (!enabled || !text.trim() || dismissed) return null;

  const cleanLink = (link || "").trim();
  const isExternal = /^https?:\/\//i.test(cleanLink);
  const isInternal = cleanLink.startsWith("/") && !cleanLink.startsWith("//");
  const isHash = cleanLink.startsWith("#") && cleanLink.length > 1;

  return (
    <div className="bg-primary text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6 sm:text-sm">
        <div className="min-w-0 flex-1 text-center font-medium">
          {isExternal ? (
            <a
              href={cleanLink}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 hover:underline"
            >
              {text} →
            </a>
          ) : isInternal ? (
            <Link
              href={cleanLink}
              className="underline-offset-2 hover:underline"
            >
              {text} →
            </Link>
          ) : isHash ? (
            <a
              href={cleanLink}
              className="underline-offset-2 hover:underline"
            >
              {text} →
            </a>
          ) : (
            <span>{text}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="关闭公告"
          className="shrink-0 rounded px-1.5 py-0.5 text-white/80 transition-colors hover:bg-white/15 hover:text-white"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
