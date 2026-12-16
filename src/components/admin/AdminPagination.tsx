"use client";

export default function AdminPagination({
  page,
  total,
  pageSize,
  onPageChange,
  onPageSizeChange,
  unit = "条",
}: {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  unit?: string;
}) {
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
      <div className="flex items-center gap-3">
        <span>
          共 {total} {unit}，第 {page} / {totalPages} 页
        </span>
        <label className="flex items-center gap-1.5">
          <span>每页</span>
          <select
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value) || 20);
              onPageChange(1);
            }}
            className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-primary"
          >
            {[20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <span>{unit}</span>
        </label>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="rounded-lg border border-line bg-surface px-3 py-1 text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
          >
            上一页
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            className="rounded-lg border border-line bg-surface px-3 py-1 text-ink-soft hover:border-primary hover:text-primary disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}
