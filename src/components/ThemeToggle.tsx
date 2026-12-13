"use client";

import { useSyncExternalStore } from "react";

const THEME_EVENT = "codenice-theme-change";

function subscribe(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getServerSnapshot(): boolean {
  return false;
}

export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function toggle() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      // ignore storage restrictions
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "切换到浅色模式" : "切换到暗色模式"}
      title={dark ? "切换到浅色模式" : "切换到暗色模式"}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-sm text-ink-soft transition-colors hover:border-primary hover:text-primary"
    >
      {dark ? "☀️" : "🌙"}
    </button>
  );
}
