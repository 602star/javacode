"use client";

import { useRef, useState } from "react";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";
import { fmtBytes, uploadMedia } from "@/lib/media-upload-client";
import ZipImportGuide from "./ZipImportGuide";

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
  mediaCount?: number;
  mediaBytes?: number;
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
  const [zipToken, setZipToken] = useState<string | null>(null);
  const [zipPct, setZipPct] = useState<number | null>(null);

  function reset() {
    if (zipToken) {
      fetch(`/api/admin/projects/import-zip?token=${encodeURIComponent(zipToken)}`, {
        method: "DELETE",
      }).catch(() => {});
    }
    setZipToken(null);
    setZipPct(null);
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
    if (zipToken) {
      fetch(`/api/admin/projects/import-zip?token=${encodeURIComponent(zipToken)}`, {
        method: "DELETE",
      }).catch(() => {});
      setZipToken(null);
    }
    if (/\.zip$/i.test(file.name)) {
      // ZIP 包（含图片/视频）：分片上传到服务端临时目录后再预检
      try {
        setZipPct(0);
        const { token } = await uploadMedia(file, "package", (l, t) =>
          setZipPct(Math.round((l / t) * 100))
        );
        if (!token) throw new Error("上传失败");
        setZipToken(token);
        setPkg({ zip: true });
        setFileName(`${file.name}（${fmtBytes(file.size)}）`);
        const res = await fetch("/api/admin/projects/import-zip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, dryRun: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.error || "校验未通过，请查看下方问题清单");
          setPreview({ projectCount: 0, categories: [], tags: [], issues: data.issues || [] });
        } else {
          setPreview({
            projectCount: data.projectCount ?? 0,
            categories: data.categories ?? [],
            tags: data.tags ?? [],
            issues: data.issues ?? [],
            mediaCount: data.mediaCount,
            mediaBytes: data.mediaBytes,
          });
        }
      } catch (err) {
        setError(err instanceof Error && err.message !== "network" ? err.message : "ZIP 上传失败，请重试");
      } finally {
        setZipPct(null);
        setBusy(false);
      }
      return;
    }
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
      const res = zipToken
        ? await fetch("/api/admin/projects/import-zip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: zipToken }),
          })
        : await fetch("/api/admin/projects/import", {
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
      setZipToken(null);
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

  async function handleExport(ids?: string[], format: "json" | "zip" = "json") {
    setExporting(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (ids && ids.length > 0) qs.set("ids", ids.join(","));
      if (format === "zip") qs.set("format", "zip");
      // ZIP 可能很大：交给浏览器原生下载，避免整体读入内存
      const a = document.createElement("a");
      a.href = `/api/admin/projects/export${qs.toString() ? `?${qs}` : ""}`;
      a.download = "";
      document.body.appendChild(a);
      a.click();
      a.remove();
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
        <h2 className="text-sm font-semibold text-ink">📥 导入 JSON / ZIP</h2>
        <p className="mt-1 text-xs text-muted">
          上传 JSON（仅数据）或 ZIP（含图片/视频，支持超大文件，自动分片上传），批量<strong className="text-ink-soft">新建</strong>项目；
          不会修改任何已有项目。分类与标签缺失时会自动补建。
        </p>

        <ZipImportGuide />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json,application/zip,.zip"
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
          {zipPct !== null && (
            <span className="text-xs text-primary">上传导入包中 {zipPct}%…</span>
          )}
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
              预检：识别到 {preview.projectCount} 个项目{preview.mediaCount ? `，含 ${preview.mediaCount} 个媒体文件（${fmtBytes(preview.mediaBytes ?? 0)}）` : ""}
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
        <h2 className="text-sm font-semibold text-ink">📤 导出</h2>
        <p className="mt-1 text-xs text-muted">
          JSON 为模板格式，可交给 AI 参考改写；ZIP 额外打包相册/封面/视频等站内媒体，
          可完整迁移到另一个站点。不含浏览量等运行时数据与交付文件。单个项目请在项目列表中点「导出 / 导出ZIP」。
        </p>
        <button
          type="button"
          onClick={() => handleExport()}
          disabled={exporting}
          className="mt-3 rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink-soft transition-colors hover:bg-bg disabled:opacity-50"
        >
          {exporting ? "导出中…" : "⬇️ 导出全部（JSON）"}
        </button>
        <button
          type="button"
          onClick={() => handleExport(undefined, "zip")}
          disabled={exporting}
          className="ml-2 mt-3 rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink-soft transition-colors hover:bg-bg disabled:opacity-50"
        >
          ⬇️ 导出全部（ZIP，含媒体）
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