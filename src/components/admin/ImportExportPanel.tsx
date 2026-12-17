"use client";

import { useRef, useState } from "react";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type Issue = { path: string; message: string; level: "error" | "warning" };

type ImportReport = {
  ok: boolean;
  partial?: boolean;
  created: number;
  failed: number;
  items: Array<{ index: number; title: string; id?: string; ok: boolean; error?: string }>;
  issues: Issue[];
  createdCategories: string[];
  createdTags: string[];
  error?: string;
};

type Preview = {
  projectCount: number;
  categories: Array<{ slug: string; label: string }>;
  tags: string[];
  issues: Issue[];
};

// 项目导入 / 导出面板：JSON 包进出，面向 AI 批量生成的内容
export default function ImportExportPanel({ onImported }: { onImported: () => void }) {
  const { toast, confirmDialog } = useAdminFeedback();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pkg, setPkg] = useState<unknown>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  function reset() {
    setPkg(null);
    setFileName("");
    setPreview(null);
    setReport(null);
    setError("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    setPreview(null);
    setReport(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setError("文件不是合法 JSON，请检查格式");
        setPkg(null);
        setFileName("");
        return;
      }
      setPkg(parsed);
      setFileName(file.name);

      // 预检：只校验不写库
      const res = await fetch("/api/admin/projects/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ package: parsed, dryRun: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "校验未通过，请查看下方问题清单");
        setPreview({
          projectCount: 0,
          categories: [],
          tags: [],
          issues: data.issues || [],
        });
      } else {
        setPreview({
          projectCount: data.projectCount ?? 0,
          categories: data.categories ?? [],
          tags: data.tags ?? [],
          issues: data.issues ?? [],
        });
      }
    } catch {
      setError("读取文件失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (!pkg || !preview || preview.projectCount === 0) return;
    const ok = await confirmDialog({
      title: "确认批量导入",
      message: `将新建 ${preview.projectCount} 个项目（不会修改任何已有项目）。确定继续？`,
      confirmText: "确认导入",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/projects/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ package: pkg }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = data.error || `导入失败（HTTP ${res.status}）`;
        setError(errMsg);
        toast(errMsg, "error");
        return;
      }
      const nextReport = data as ImportReport;
      setReport(nextReport);
      setPreview(null);
      setPkg(null);
      setFileName("");
      if (fileRef.current) fileRef.current.value = "";
      if (nextReport.created > 0) {
        toast(`已成功导入 ${nextReport.created} 个项目`);
        onImported();
      }
    } catch {
      setError("导入失败，请重试");
      toast("导入失败，请重试", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleExport(ids?: string[]) {
    setExporting(true);
    setError("");
    try {
      const url = ids && ids.length > 0
        ? `/api/admin/projects/export?ids=${encodeURIComponent(ids.join(","))}`
        : "/api/admin/projects/export";
      const res = await fetch(url);
      if (!res.ok) {
        setError("导出失败");
        return;
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `projects-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setError("导出失败，请重试");
    } finally {
      setExporting(false);
    }
  }

  const errs = preview?.issues.filter((i) => i.level === "error") ?? [];
  const warns = preview?.issues.filter((i) => i.level === "warning") ?? [];

  return (
    <div className="mt-6 space-y-4">
      {/* 导入 */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">📥 导入 JSON</h2>
        <p className="mt-1 text-xs text-muted">
          上传符合模板格式的 JSON，批量<strong className="text-ink-soft">新建</strong>项目；
          不会修改任何已有项目。分类与标签缺失时会自动补建。
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFile}
            disabled={busy}
            className="block text-xs text-ink-soft file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary"
          />
          <a
            href="/templates/project-package-template.json"
            download
            className="text-xs text-primary hover:underline"
          >
            ⬇️ 下载 JSON 模板
          </a>
          {(pkg || error) && (
            <button
              type="button"
              onClick={reset}
              className="text-xs text-muted hover:underline"
            >
              清空
            </button>
          )}
        </div>

        {fileName && (
          <p className="mt-2 text-xs text-ink-soft">
            已选择：<span className="font-mono">{fileName}</span>
            {busy && <span className="ml-2 text-muted">校验中…</span>}
          </p>
        )}

        {/* 预检结果 */}
        {preview && (
          <div className="mt-3 rounded-lg border border-line bg-bg p-3">
            <div className="text-xs font-medium text-ink">
              预检：识别到 {preview.projectCount} 个项目
              {preview.categories.length > 0 && (
                <span className="ml-3 font-normal text-muted">
                  分类 {preview.categories.length} 个
                </span>
              )}
              {preview.tags.length > 0 && (
                <span className="ml-3 font-normal text-muted">
                  标签 {preview.tags.length} 个
                </span>
              )}
            </div>

            {errs.length === 0 && warns.length === 0 && (
              <p className="mt-2 text-xs text-success">
                ✓ 未发现问题，可以导入
              </p>
            )}

            {errs.length > 0 && (
              <div className="mt-2">
                <div className="text-xs font-medium text-red-600">
                  错误 {errs.length} 条（需修正后才能导入）
                </div>
                <ul className="mt-1 space-y-0.5">
                  {errs.slice(0, 20).map((it, i) => (
                    <li key={i} className="text-xs text-red-600">
                      <span className="font-mono text-[11px]">{it.path}</span>
                      {" — "}
                      {it.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {warns.length > 0 && (
              <div className="mt-2">
                <div className="text-xs font-medium text-amber-600">
                  提示 {warns.length} 条（不影响导入）
                </div>
                <ul className="mt-1 space-y-0.5">
                  {warns.slice(0, 20).map((it, i) => (
                    <li key={i} className="text-xs text-amber-600">
                      <span className="font-mono text-[11px]">{it.path}</span>
                      {" — "}
                      {it.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={confirmImport}
              disabled={busy || errs.length > 0 || preview.projectCount === 0}
              className="mt-3 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? "导入中…" : `确认导入 ${preview.projectCount} 个项目`}
            </button>
          </div>
        )}

        {/* 导入报告 */}
        {report && (
          <div className="mt-3 rounded-lg border border-line bg-bg p-3">
            <div className="text-xs font-medium text-ink">
              导入完成：成功 {report.created} 个
              {report.failed > 0 && (
                <span className="ml-2 text-red-600">失败 {report.failed} 个</span>
              )}
            </div>
            {(report.createdCategories ?? []).length > 0 && (
              <p className="mt-1 text-xs text-muted">
                新增分类：{report.createdCategories.join("、")}
              </p>
            )}
            {(report.createdTags ?? []).length > 0 && (
              <p className="mt-1 text-xs text-muted">
                新增标签：{report.createdTags.join("、")}
              </p>
            )}
            {(report.items ?? []).some((it) => !it.ok) && (
              <ul className="mt-2 space-y-0.5">
                {(report.items ?? [])
                  .filter((it) => !it.ok)
                  .slice(0, 20)
                  .map((it, i) => (
                    <li key={i} className="text-xs text-red-600">
                      #{it.index + 1} {it.title} — {it.error}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* 导出 */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">📤 导出 JSON</h2>
        <p className="mt-1 text-xs text-muted">
          导出全部项目为模板格式，可直接交给 AI 参考改写，或作为备份归档。
          不含浏览量等运行时数据。
        </p>
        <button
          type="button"
          onClick={() => handleExport()}
          disabled={exporting}
          className="mt-3 rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink-soft transition-colors hover:bg-bg disabled:opacity-50"
        >
          {exporting ? "导出中…" : "⬇️ 导出全部项目"}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </div>
      )}
    </div>
  );
}