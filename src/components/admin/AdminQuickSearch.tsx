"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

type SearchData = {
  projects: Array<{ id: string; title: string; price: string | null; status: string }>;
  users: Array<{ id: number; email: string; nickname: string | null; status: string }>;
  codes: Array<{
    id: number;
    code: string;
    status: string;
    note: string | null;
    project_id: string;
    project_title: string | null;
  }>;
  grants: Array<{
    id: number;
    project_id: string;
    code: string | null;
    revoked: number;
    expires_at: string | null;
    project_title: string | null;
    email: string | null;
  }>;
};

export default function AdminQuickSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SearchData | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const kw = q.trim();
    if (!kw) return;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(kw)}`);
        if (res.ok) setData(await res.json());
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [q, open]);

  const projects = data?.projects ?? [];
  const users = data?.users ?? [];
  const codes = data?.codes ?? [];
  const grants = data?.grants ?? [];
  const totalHits =
    projects.length + users.length + codes.length + grants.length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-xs text-muted transition-colors hover:border-primary hover:text-ink"
      >
        <span>🔍 售后速查...</span>
        <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">
          ⌘K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20 backdrop-blur-xs"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <span className="text-muted">🔍</span>
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => {
                  const next = e.target.value;
                  setQ(next);
                  if (!next.trim()) setData(null);
                }}
                placeholder="输入邮箱、兑换码、订单号或项目名，一键直达..."
                className="flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
              />
              {loading && <span className="text-xs text-muted">检索中...</span>}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded px-1.5 py-0.5 text-xs text-muted hover:bg-bg hover:text-ink"
              >
                ESC
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 text-xs">
              {!q.trim() ? (
                <p className="py-8 text-center text-muted">
                  支持同时检索：项目、注册用户、兑换码（含备注/订单号）、交付凭证
                </p>
              ) : !data || totalHits === 0 ? (
                <p className="py-8 text-center text-muted">
                  {loading ? "搜索中..." : "未找到匹配记录"}
                </p>
              ) : (
                <div className="space-y-4">
                  {users.length > 0 && (
                    <div>
                      <div className="mb-1.5 px-2 font-semibold text-muted">
                        👥 用户（{users.length}）
                      </div>
                      <div className="space-y-1">
                        {users.map((u) => (
                          <Link
                            key={u.id}
                            href={`/admin/users/${u.id}`}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between rounded-lg px-2.5 py-2 hover:bg-bg"
                          >
                            <span className="font-medium text-ink">
                              {u.email}
                              {u.nickname ? `（${u.nickname}）` : ""}
                            </span>
                            <span className="text-muted">查看画像 →</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {codes.length > 0 && (
                    <div>
                      <div className="mb-1.5 px-2 font-semibold text-muted">
                        🎟️ 兑换码（{codes.length}）
                      </div>
                      <div className="space-y-1">
                        {codes.map((c) => (
                          <Link
                            key={c.id}
                            href={`/admin/redeem-codes?q=${encodeURIComponent(c.code)}`}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 hover:bg-bg"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-mono font-semibold text-ink">
                                {c.code}
                              </span>
                              <span className="ml-2 text-muted">
                                {c.project_title || c.project_id}
                                {c.note ? ` · ${c.note}` : ""}
                              </span>
                            </div>
                            <span className="shrink-0 text-muted">{c.status}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {grants.length > 0 && (
                    <div>
                      <div className="mb-1.5 px-2 font-semibold text-muted">
                        🔑 交付凭证（{grants.length}）
                      </div>
                      <div className="space-y-1">
                        {grants.map((g) => (
                          <Link
                            key={g.id}
                            href={`/admin/grants?q=${encodeURIComponent(g.code || g.email || g.project_title || g.project_id)}`}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 hover:bg-bg"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-medium text-ink">
                                {g.project_title || g.project_id}
                              </span>
                              <span className="ml-2 text-muted">
                                {g.email || "访客"}
                                {g.code ? ` · ${g.code}` : ""}
                              </span>
                            </div>
                            <span className="shrink-0 text-muted">
                              {g.revoked ? "已撤销" : g.expires_at ? `止 ${g.expires_at.slice(0, 10)}` : "永久"}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {projects.length > 0 && (
                    <div>
                      <div className="mb-1.5 px-2 font-semibold text-muted">
                        📦 项目（{projects.length}）
                      </div>
                      <div className="space-y-1">
                        {projects.map((p) => (
                          <Link
                            key={p.id}
                            href={`/admin/projects?q=${encodeURIComponent(p.title)}`}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 hover:bg-bg"
                          >
                            <span className="truncate font-medium text-ink">
                              {p.title}
                            </span>
                            <span className="shrink-0 text-muted">
                              {p.price || "—"} · {p.status === "published" ? "已发布" : "草稿"}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
