"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LogoutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/user/logout", { method: "POST" });
      router.push("/");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={logout}
      disabled={busy}
      className={
        className ??
        "rounded-lg border border-line px-4 py-2 text-sm text-ink-soft transition-colors hover:border-red-300 hover:text-red-600 disabled:opacity-50"
      }
    >
      {busy ? "退出中..." : "退出登录"}
    </button>
  );
}
