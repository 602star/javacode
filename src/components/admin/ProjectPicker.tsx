"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type PickerProject = {
  id: string;
  title: string;
  status?: string;
  category?: string;
  tags?: string[];
};

export type PickerCategory = {
  slug: string;
  label: string;
};

/**
 * 可搜索、按分类与技术栈标签筛选的项目选择器（适用于项目数量较多时的后台下拉选择）。
 */
export default function ProjectPicker({
  projects,
  categories = [],
  value,
  onChange,
  placeholder = "请选择项目",
  allowAll = false,
  allLabel = "全部项目",
  className = "",
  ariaLabel = "选择项目",
}: {
  projects: PickerProject[];
  categories?: PickerCategory[];
  value: string;
  onChange: (projectId: string) => void;
  placeholder?: string;
  allowAll?: boolean;
  allLabel?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [kw, setKw] = useState("");
  const [cat, setCat] = useState("");
  const [tag, setTag] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const catLabelMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of categories) m.set(c.slug, c.label);
    return m;
  }, [categories]);

  // 当前分类下实际存在的分类与标签
  const availableCategories = useMemo(() => {
    const used = new Set(projects.map((p) => p.category).filter(Boolean));
    const ordered = categories.filter((c) => used.has(c.slug));
    for (const slug of used) {
      if (slug && !catLabelMap.has(slug)) {
        ordered.push({ slug, label: slug });
      }
    }
    return ordered;
  }, [projects, categories, catLabelMap]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      if (cat && p.category !== cat) continue;
      for (const t of p.tags ?? []) {
        if (t) set.add(t);
      }
    }
    return Array.from(set);
  }, [projects, cat]);

  const filtered = useMemo(() => {
    const q = kw.trim().toLowerCase();
    return projects.filter((p) => {
      if (cat && p.category !== cat) return false;
      if (tag && !(p.tags ?? []).includes(tag)) return false;
      if (!q) return true;
      const catName = (p.category && catLabelMap.get(p.category)) || p.category || "";
      return (
        p.title.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q) ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [projects, cat, tag, kw, catLabelMap]);

  const selected = projects.find((p) => p.id === value);

  const select = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-left text-sm text-ink transition-colors hover:border-primary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
      >
        <span className="min-w-0 flex-1 truncate">
          {selected ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="truncate">{selected.title}</span>
              {selected.status && selected.status !== "published" && (
                <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                  已下架/草稿
                </span>
              )}
            </span>
          ) : (
            <span className="text-muted">
              {allowAll ? allLabel : placeholder}
            </span>
          )}
        </span>
        <span className="shrink-0 text-xs text-muted">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 min-w-[300px] overflow-hidden rounded-xl border border-line bg-surface shadow-xl">
          {/* 搜索框 */}
          <div className="border-b border-line p-2.5">
            <input
              type="text"
              value={kw}
              onChange={(e) => setKw(e.target.value)}
              placeholder="搜索项目名 / 标签 / ID..."
              autoFocus
              className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink focus:border-primary focus:outline-none"
            />

            {/* 分类筛选 */}
            {availableCategories.length > 1 && (
              <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
                <span className="text-muted">分类：</span>
                <button
                  type="button"
                  onClick={() => {
                    setCat("");
                    setTag("");
                  }}
                  className={`rounded px-2 py-0.5 transition-colors ${
                    !cat
                      ? "bg-ink text-white"
                      : "bg-bg text-ink-soft hover:text-primary"
                  }`}
                >
                  全部
                </button>
                {availableCategories.map((c) => (
                  <button
                    key={c.slug}
                    type="button"
                    onClick={() => {
                      setCat(cat === c.slug ? "" : c.slug);
                      setTag("");
                    }}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      cat === c.slug
                        ? "bg-primary text-white"
                        : "bg-bg text-ink-soft hover:text-primary"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}

            {/* 标签筛选 */}
            {availableTags.length > 0 && (
              <div className="mt-1.5 flex max-h-16 flex-wrap items-center gap-1 overflow-y-auto text-[11px]">
                <span className="text-muted">标签：</span>
                {availableTags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTag(tag === t ? "" : t)}
                    className={`rounded border px-1.5 py-0.5 transition-colors ${
                      tag === t
                        ? "border-primary bg-primary-soft font-medium text-primary"
                        : "border-line bg-bg text-ink-soft hover:border-primary/50"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 项目列表 */}
          <div className="max-h-60 overflow-y-auto p-1.5">
            {allowAll && (
              <button
                type="button"
                onClick={() => select("")}
                className={`mb-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  !value
                    ? "bg-primary-soft font-medium text-primary"
                    : "text-ink-soft hover:bg-bg"
                }`}
              >
                <span>{allLabel}</span>
                {!value && <span>✓</span>}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted">
                没有匹配的项目
              </div>
            ) : (
              filtered.map((p) => {
                const isSelected = p.id === value;
                const catName =
                  (p.category && catLabelMap.get(p.category)) || p.category;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => select(p.id)}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      isSelected
                        ? "bg-primary-soft/70 text-ink"
                        : "hover:bg-bg"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-ink">
                        <span className="truncate">{p.title}</span>
                        {p.status && p.status !== "published" && (
                          <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700">
                            已下架/草稿
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-muted">
                        {[catName, ...(p.tags ?? []).slice(0, 4)]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    {isSelected && (
                      <span className="shrink-0 text-xs font-semibold text-primary">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
