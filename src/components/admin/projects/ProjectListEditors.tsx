"use client";

import { useState } from "react";
import { useAdminFeedback } from "../AdminFeedbackProvider";
import { codeKey } from "./project-list";
import { INPUT_CLS, type ProjectRow, type TagOption } from "./types";

const button = "rounded-md bg-primary px-3 py-1.5 font-medium text-white disabled:opacity-50";

export function CodeWarning({ projects, id, code }: {
  projects: ProjectRow[]; id: string | null; code: string;
}) {
  const key = codeKey(code);
  if (!key) return null;
  const matches = projects.filter((p) => p.id !== id && codeKey(p.internal_code) === key);
  if (!matches.length) return null;
  return (
    <p role="status" className="mt-1 whitespace-normal break-words text-xs text-amber-700">
      编码与「{matches[0].title}」{matches.length > 1 ? `等 ${matches.length} 个项目` : ""}重复，仍可保存。
    </p>
  );
}

export function QuickEdit({ project, projects, close, reload }: {
  project: ProjectRow; projects: ProjectRow[]; close: () => void; reload: () => void;
}) {
  const [price, setPrice] = useState(project.price ?? "");
  const [code, setCode] = useState(project.internal_code ?? "");
  const [note, setNote] = useState(project.admin_note ?? "");
  const [busy, setBusy] = useState(false);
  const { toast } = useAdminFeedback();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/projects/${encodeURIComponent(project.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "quick_edit", price, internalCode: code, adminNote: note }),
      });
      if (!res.ok) return toast((await res.json()).error || "保存失败", "error");
      toast("已保存快速编辑");
      close();
      reload();
    } catch {
      toast("网络错误，请检查保存结果", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex items-start gap-4 bg-bg px-5 py-4 text-xs">
      <label className="w-36">常规售价
        <input className={INPUT_CLS + " mt-1"} maxLength={32} placeholder="如 ¥199" value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      <div className="w-52">
        <label>内部编码
          <input className={INPUT_CLS + " mt-1"} maxLength={64} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <CodeWarning projects={projects} id={project.id} code={code} />
      </div>
      <label className="flex-1">内部备注
        <textarea className={INPUT_CLS + " mt-1"} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className={button + " mt-6"} disabled={busy}>保存</button>
      <button type="button" disabled={busy} className="mt-6 py-1.5" onClick={close}>取消</button>
    </form>
  );
}

const modes = { add: "追加", remove: "移除", replace: "替换全部" };

export function BulkTags({ ids, options, busy, setBusy, reload }: {
  ids: string[]; options: TagOption[]; busy: boolean; setBusy: (busy: boolean) => void; reload: () => void;
}) {
  const [mode, setMode] = useState<keyof typeof modes>("add");
  const [text, setText] = useState("");
  const { toast, confirmDialog } = useAdminFeedback();
  const tags = [...new Set(text.split(/[,，]/).map((s) => s.trim()).filter(Boolean))];

  async function apply() {
    if (!await confirmDialog({
      title: `${modes[mode]}标签`,
      message: `对选中的 ${ids.length} 个项目${modes[mode]}标签「${tags.join("、")}」？` +
        (mode === "replace" ? " 原有标签会被覆盖。" : ""),
      confirmText: "确认修改",
      danger: mode === "replace",
    })) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit_tags", mode, tags, ids }),
      });
      const result = await res.json();
      if (!res.ok) return toast(result.error || "标签修改失败", "error");
      toast(`已修改 ${result.affected} 个项目的标签`);
      reload();
    } catch {
      toast("网络错误，请检查修改结果", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="批量标签操作" value={mode} className="rounded-md border border-line bg-surface p-1"
        onChange={(e) => setMode(e.target.value as keyof typeof modes)}>
        {Object.entries(modes).map(([key, label]) => <option value={key} key={key}>{label}标签</option>)}
      </select>
      <input aria-label="批量标签" placeholder="多个标签用逗号分隔" list="batch-tags"
        className="w-40 rounded-md border border-line bg-surface px-2 py-1"
        value={text} onChange={(e) => setText(e.target.value)} />
      <datalist id="batch-tags">{options.map((t) => <option key={t.id} value={t.name} />)}</datalist>
      <button type="button" className={button} disabled={busy || !tags.length} onClick={apply}>应用标签</button>
    </div>
  );
}
