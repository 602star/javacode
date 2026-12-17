"use client";

import { useEffect, useRef, useState } from "react";

export default function FooterQr({
  label,
  placeholder,
  image,
  hint,
}: {
  label: string;
  placeholder: string;
  image?: string;
  hint: string;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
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

  return (
    <div ref={boxRef} className="group relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="cursor-pointer text-sm text-ink-soft transition-colors hover:text-primary"
      >
        {label}
      </button>
      <div
        className={`absolute bottom-full right-0 z-40 mb-3 w-44 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-3 text-center shadow-lg transition-all duration-200 ${
          open
            ? "pointer-events-auto translate-y-0 opacity-100"
            : "pointer-events-none translate-y-1 opacity-0 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100"
        }`}
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={label}
            className="aspect-square w-full rounded-lg object-cover"
          />
        ) : (
          <div className="flex aspect-square w-full items-center justify-center rounded-lg bg-bg font-display text-2xl text-muted">
            {placeholder}
          </div>
        )}
        <p className="mt-2 text-xs text-ink-soft">{hint}</p>
      </div>
    </div>
  );
}
