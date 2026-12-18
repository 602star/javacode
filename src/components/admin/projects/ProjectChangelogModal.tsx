"use client";

import { useEffect, useState } from "react";
import { INPUT_CLS, type ChangelogItem } from "./types";

export default function ProjectChangelogModal({
  project,
  onClose,
  onPublished,
}: {
  project: { id: string; title: string } | null;
  onClose: () => void;
  onPublished: () => void;
}) {
  const [changelogs, setChangelogs] = useState<ChangelogItem[]>([]);
  const [version, setVersion] = useState("");
  const [content, setContent] = useState("");
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    fetch(`/api/admin/projects/${project.id}/changelogs`)
      .then((res) => res.json().catch(() => ({})))
      .then((d) => {
        if (!cancelled) setChangelogs(d.changelogs || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [project]);

  if (!project) return null;

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !version.trim() || !content.trim()) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/admin/projects/${project.id}/changelogs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: version.trim(),
          content: content.trim(),
          notifyBuyers: notify,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setVersion("");
        setContent("");
        setMsg(
          notify
            ? `已发布更新日志，并通知了 ${d.notified ?? 0} 位已购用户`
            : "已发布更新日志"
        );
        const listRes = await fetch(`/api/admin/projects/${project.id}/changelogs`);
        const listData = await listRes.json().catch(() => ({}));
        setChangelogs(listData.changelogs || []);
        onPublished();
      } else {
        setMsg(d.error || "发布失败");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-ink">
            📝 更新日志 · {project.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-bg hover:text-ink"
          >
            ✕
          </button>
        </div>
        <form onSubmit={publish} className="mt-4 space-y-3">
          <input
            required
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="版本号，如 v1.2.0"
            className={INPUT_CLS}
          />
          <textarea
            required
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="本次更新内容（如升级 Spring Boot 3.4、修复 SQL 导入兼容性问题）"
            className={INPUT_CLS}
          />
          <label className="flex items-center gap-2 text-xs text-ink-soft">
            <input
              type="checkbox"
              checked={notify}
              onChange={(e) => setNotify(e.target.checked)}
            />
            发布后自动发送邮件通知该项目的所有已购用户
          </label>
          <div className="flex items-center justify-between gap-2">
            {msg ? <span className="text-xs text-success">{msg}</span> : <span />}
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? "发布中..." : "发布更新日志"}
            </button>
          </div>
        </form>
        {changelogs.length > 0 && (
          <div className="mt-4 max-h-52 space-y-2 overflow-y-auto border-t border-line pt-3 text-xs">
            {changelogs.map((c) => (
              <div key={c.id} className="rounded-lg bg-bg p-2.5">
                <div className="flex items-center justify-between text-muted">
                  <span className="font-mono font-semibold text-primary">
                    {c.version}
                  </span>
                  <span>
                    {c.created_at.slice(0, 16)}
                    {c.notified_count > 0 ? ` · 已通知 ${c.notified_count} 人` : ""}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-line text-ink-soft">{c.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
