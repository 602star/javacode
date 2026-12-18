"use client";

import { normalizeDeliveryFiles, normalizeDeliveryLinks } from "@/lib/delivery";
import type { CategoryOption, ProjectRow } from "./types";

export default function ProjectTable({
  loading,
  projects,
  categories,
  viewMode,
  selectedIds,
  allSelected,
  togglingId,
  onToggleAll,
  onToggleOne,
  onToggleStatus,
  onEdit,
  onExport,
  onClone,
  onChangelog,
  onRemove,
  onRestore,
  onPurge,
}: {
  loading: boolean;
  projects: ProjectRow[];
  categories: CategoryOption[];
  viewMode: "active" | "trash";
  selectedIds: string[];
  allSelected: boolean;
  togglingId: string | null;
  onToggleAll: (checked: boolean) => void;
  onToggleOne: (id: string, checked: boolean) => void;
  onToggleStatus: (p: ProjectRow) => void;
  onEdit: (p: ProjectRow) => void;
  onExport: (p: ProjectRow, format: "json" | "zip") => void;
  onClone: (p: ProjectRow) => void;
  onChangelog: (p: ProjectRow) => void;
  onRemove: (p: ProjectRow) => void;
  onRestore: (p: ProjectRow) => void;
  onPurge: (p: ProjectRow) => void;
}) {
  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full min-w-[940px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="w-10 px-3 py-3">
              <input
                type="checkbox"
                aria-label="全选当前列表项目"
                checked={allSelected}
                onChange={(e) => onToggleAll(e.target.checked)}
              />
            </th>
            <th className="px-4 py-3 font-medium">项目</th>
            <th className="px-4 py-3 font-medium">分类</th>
            <th className="px-4 py-3 font-medium">价格</th>
            <th className="px-4 py-3 font-medium">交付</th>
            <th className="px-4 py-3 font-medium">库存 / 浏览</th>
            <th className="px-4 py-3 font-medium">状态</th>
            <th className="px-4 py-3 font-medium">更新时间</th>
            <th className="px-4 py-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={9} className="px-4 py-10 text-center text-muted">
                加载中...
              </td>
            </tr>
          ) : projects.length === 0 ? (
            <tr>
              <td colSpan={9} className="px-4 py-10 text-center text-muted">
                暂无匹配项目
              </td>
            </tr>
          ) : (
            projects.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label={`选择 ${p.title}`}
                    checked={selectedIds.includes(p.id)}
                    onChange={(e) => onToggleOne(p.id, e.target.checked)}
                  />
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {p.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.cover}
                        alt=""
                        className="h-8 w-12 rounded object-cover"
                      />
                    ) : (
                      <span className="flex h-8 w-12 items-center justify-center rounded bg-bg text-xs text-muted">
                        无图
                      </span>
                    )}
                    <div>
                      <div className="font-medium text-ink">{p.title}</div>
                      <div className="mt-0.5 text-xs text-muted">
                        {(p.tags || []).join(" · ")}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-ink-soft">
                  {categories.find((c) => c.slug === p.category)?.label ?? p.category}
                </td>
                <td className="px-4 py-3 text-ink-soft">
                  {p.promo_price ? (
                    <div className="flex flex-col">
                      <span className="font-semibold text-red-600">
                        {p.promo_price}
                        <span className="ml-1 rounded bg-red-50 px-1 py-0.5 text-[10px] font-medium text-red-600">
                          特价
                        </span>
                      </span>
                      {p.price && (
                        <span className="text-[11px] text-muted line-through">
                          {p.price}
                        </span>
                      )}
                    </div>
                  ) : (
                    p.price || "—"
                  )}
                </td>
                <td className="px-4 py-3">
                  {(() => {
                    const fCount = normalizeDeliveryFiles(
                      p.delivery_files,
                      p.delivery_file
                    ).length;
                    const lCount = normalizeDeliveryLinks(
                      p.delivery_links,
                      p.delivery_url,
                      p.delivery_code
                    ).length;
                    if (fCount > 0 && lCount > 0) {
                      return (
                        <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                          站内({fCount}) + 外链({lCount})
                        </span>
                      );
                    }
                    if (fCount > 0) {
                      return (
                        <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                          站内托管{fCount > 1 ? `(${fCount})` : ""}
                        </span>
                      );
                    }
                    if (lCount > 0 || p.delivery_note || p.delivery_code) {
                      return (
                        <span className="rounded-md bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                          外链{lCount > 1 ? `(${lCount})` : ""}
                        </span>
                      );
                    }
                    return (
                      <span className="rounded-md bg-line px-2 py-0.5 text-xs font-medium text-muted">
                        未配置
                      </span>
                    );
                  })()}
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft">
                  <div>
                    码库存{" "}
                    <span
                      className={
                        (p.unused_codes_count ?? 0) === 0
                          ? "font-semibold text-amber-600"
                          : "font-medium text-ink"
                      }
                    >
                      {p.unused_codes_count ?? 0}
                    </span>
                  </div>
                  <div className="text-muted">
                    {p.views.toLocaleString()} 浏览
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                      p.status === "published"
                        ? "bg-success/10 text-success"
                        : "bg-line text-muted"
                    }`}
                  >
                    {p.status === "published" ? "已发布" : "草稿"}
                  </span>
                </td>
                <td className="px-4 py-3 text-ink-soft">
                  {viewMode === "trash" && p.deleted_at ? (
                    <div className="text-xs">
                      <div className="text-red-600">删于 {p.deleted_at}</div>
                      <div className="text-muted">更于 {p.updated_at}</div>
                    </div>
                  ) : (
                    p.updated_at
                  )}
                </td>
                <td className="px-4 py-3">
                  {viewMode === "trash" ? (
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => onRestore(p)}
                        className="text-sm font-medium text-success hover:underline"
                      >
                        恢复项目
                      </button>
                      <button
                        type="button"
                        onClick={() => onPurge(p)}
                        className="text-sm text-red-600 hover:underline"
                      >
                        彻底删除
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => onToggleStatus(p)}
                        disabled={togglingId === p.id}
                        className={`text-sm hover:underline disabled:opacity-50 ${
                          p.status === "published" ? "text-amber-600" : "text-success"
                        }`}
                      >
                        {togglingId === p.id
                          ? "处理中..."
                          : p.status === "published"
                            ? "下架"
                            : "上架"}
                      </button>
                      <a
                        href={`/project/${p.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        预览
                      </a>
                      <button
                        onClick={() => onEdit(p)}
                        className="text-sm text-primary hover:underline"
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => onExport(p, "json")}
                        title="导出此项目为 JSON"
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        导出
                      </button>
                      <button
                        onClick={() => onExport(p, "zip")}
                        title="导出此项目为 ZIP（含相册图片与视频）"
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        导出ZIP
                      </button>
                      <button
                        onClick={() => onClone(p)}
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        复制
                      </button>
                      <button
                        onClick={() => onChangelog(p)}
                        className="text-sm text-ink-soft hover:text-primary hover:underline"
                      >
                        日志
                      </button>
                      <button
                        onClick={() => onRemove(p)}
                        className="text-sm text-red-500 hover:underline"
                      >
                        移入回收站
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
