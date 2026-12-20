"use client";

import { useEffect, useState } from "react";
import { INPUT_CLS, type ChangelogItem } from "./types";

export default function ProjectChangelogModal({
  project,
  onClose,
  onPublished,
}: {
  project: { id: string; title: string; internal: boolean } | null;
  onClose: () => void;
  onPublished: () => void;
}) {
  const [internal, setInternal] = useState(project?.internal ?? true);
  const [note, setNote] = useState("");
  const [logs, setLogs] = useState<Array<{ username: string; content: string; created_at: string }>>([]);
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
        if (!cancelled) {
          setChangelogs(d.changelogs || []);
          setLogs(d.internalLogs || []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [project]);

  if (!project) return null;

  async function saveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !note.trim()) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/admin/projects/${project.id}/changelogs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ internalNote: note.trim() }),
      });
      const data = await res.json();
      if (!res.ok) return setMsg(data.error || "保存失败");
      setLogs(data.internalLogs);
      setNote("");
      setMsg("已保存内部日志");
    } catch {
      setMsg("网络错误，请检查保存结果");
    } finally {
      setBusy(false);
    }
  }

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
        setLogs(listData.internalLogs || []);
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
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-ink">
            项目记录 · {project.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-bg hover:text-ink"
          >
            ✕
          </button>
        </div>
        <div className="mt-3 flex gap-4 border-b border-line text-sm">
          {[true, false].map((privateMode) => (
            <button key={String(privateMode)} type="button" disabled={busy}
              onClick={() => { setInternal(privateMode); setMsg(""); }}
              className={`border-b-2 py-2 ${internal === privateMode ? "border-primary text-primary" : "border-transparent text-muted"}`}>
              {privateMode ? "内部日志" : "公开版本"}
            </button>
          ))}
        </div>
        {internal ? (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-muted">仅后台可见，不通知买家。显示最近 100 条内部记录和单项操作。</p>
            <form onSubmit={saveNote} className="space-y-2">
              <textarea required maxLength={2000} rows={3} value={note}
                onChange={(e) => setNote(e.target.value)} className={INPUT_CLS}
                placeholder="记录排查结果、待办或维护原因" />
              <div className="flex items-center justify-between text-xs">
                <span>{msg}</span>
                <button disabled={busy || !note.trim()} className="rounded-lg bg-primary px-4 py-2 text-white disabled:opacity-50">保存内部日志</button>
              </div>
            </form>
            {logs.map((item, i) => (
              <div key={i} className="rounded-lg bg-bg p-3 text-xs">
                <div className="text-muted">{item.created_at} · {item.username}</div>
                <p className="mt-1 whitespace-pre-wrap break-words">{item.content}</p>
              </div>
            ))}
          </div>
        ) : <>
        <p className="mt-3 text-xs text-muted">发布后在前台展示，并更新版本间隔。请勿填写内部信息。</p>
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
        </>}
      </div>
    </div>
  );
}
