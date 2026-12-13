"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ProjectCardData } from "@/lib/projects";
import { SORT_OPTIONS } from "@/lib/constants";
import ProjectCard from "@/components/ProjectCard";

const PAGE_SIZE = 12;
const DIFFICULTIES = ["入门", "进阶", "高级"] as const;

export default function ProjectList({
  projects,
  tags: knownTags,
  categoryLabels,
}: {
  projects: ProjectCardData[];
  tags: string[];
  categoryLabels?: Record<string, string>;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialTag = searchParams.get("tag") || "全部";
  const initialCat = searchParams.get("cat") || "";
  const initialDiff = searchParams.get("diff") || "";
  const initialQ = searchParams.get("q") || "";
  const initialSort = searchParams.get("sort") || "latest";

  const [tag, setTag] = useState(initialTag);
  const [cat, setCat] = useState(initialCat);
  const [diff, setDiff] = useState(initialDiff);
  const [query, setQuery] = useState(initialQ);
  const [sort, setSort] = useState(initialSort);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 分类（仅展示当前有项目的分类）
  const categories = useMemo(() => {
    const used = new Set(projects.map((p) => p.category));
    const orderedSlugs = categoryLabels
      ? Object.keys(categoryLabels).filter((s) => used.has(s))
      : [];
    const rest = Array.from(used).filter((s) => !orderedSlugs.includes(s));
    return [...orderedSlugs, ...rest];
  }, [projects, categoryLabels]);

  // 难度（仅当有项目设置了难度时才展示难度筛选）
  const availableDiffs = useMemo(() => {
    const used = new Set(projects.map((p) => p.difficulty).filter(Boolean));
    return DIFFICULTIES.filter((d) => used.has(d));
  }, [projects]);

  // 标签顺序由后台维护（knownTags），仅展示当前有项目在用的标签；
  // 未登记在标签库中的（历史数据）排在末尾，不丢失。
  const tags = useMemo(() => {
    const used = new Set(projects.flatMap((p) => p.tags));
    const ordered = knownTags.filter((t) => used.has(t));
    const rest = Array.from(used).filter((t) => !knownTags.includes(t));
    return ["全部", ...ordered, ...rest];
  }, [projects, knownTags]);

  // 更新 URL 参数（保持可分享/可刷新）；omitWhen 为默认值时删除该参数
  const updateParams = (updates: Record<string, { value: string; omitWhen?: string }>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, { value, omitWhen }] of Object.entries(updates)) {
      if (value && value !== omitWhen) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    router.replace(qs ? `/?${qs}` : "/", { scroll: false });
  };

  // 搜索框：本地即时过滤，URL 防抖 300ms 更新
  const handleQueryChange = (value: string) => {
    setQuery(value);
    setVisibleCount(PAGE_SIZE);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      updateParams({ q: { value, omitWhen: "" } });
    }, 300);
  };

  const filtered = useMemo(() => {
    let list = projects.filter((p) => {
      const matchCat = !cat || p.category === cat;
      const matchDiff = !diff || p.difficulty === diff;
      const matchTag = tag === "全部" || p.tags.includes(tag);
      const q = query.trim().toLowerCase();
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q));
      return matchCat && matchDiff && matchTag && matchQ;
    });

    if (sort === "hot") {
      list = [...list].sort((a, b) => b.views - a.views);
    } else {
      // 默认按置顶权重 DESC -> updatedAt DESC
      list = [...list].sort((a, b) => {
        const diffSort = (b.sortOrder || 0) - (a.sortOrder || 0);
        if (diffSort !== 0) return diffSort;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    }

    return list;
  }, [cat, diff, tag, query, sort, projects]);

  const visibleProjects = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > visibleCount;

  const hasActiveFilters = Boolean(cat || diff || tag !== "全部" || query.trim());

  const resetFilters = () => {
    setCat("");
    setDiff("");
    setTag("全部");
    setQuery("");
    setVisibleCount(PAGE_SIZE);
    updateParams({
      cat: { value: "", omitWhen: "" },
      diff: { value: "", omitWhen: "" },
      tag: { value: "全部", omitWhen: "全部" },
      q: { value: "", omitWhen: "" },
    });
  };

  return (
    <section id="projects" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      {/* 标题与搜索排序 */}
      <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
            精选项目
          </h2>
          <p className="mt-2 text-ink-soft">搜索项目，或按分类、技术栈与难度筛选</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* 搜索框 */}
          <div className="relative">
            <svg
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
              />
            </svg>
            <input
              type="text"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="搜索项目..."
              aria-label="搜索项目"
              className="w-44 rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:w-56"
            />
          </div>

          {/* 难度筛选 */}
          {availableDiffs.length > 0 && (
            <select
              value={diff}
              onChange={(e) => {
                setDiff(e.target.value);
                setVisibleCount(PAGE_SIZE);
                updateParams({ diff: { value: e.target.value, omitWhen: "" } });
              }}
              aria-label="难度筛选"
              className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft focus:border-primary focus:outline-none"
            >
              <option value="">全部难度</option>
              {availableDiffs.map((d) => (
                <option key={d} value={d}>
                  难度：{d}
                </option>
              ))}
            </select>
          )}

          {/* 排序 */}
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              updateParams({ sort: { value: e.target.value, omitWhen: "latest" } });
            }}
            aria-label="排序方式"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft focus:border-primary focus:outline-none"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 分类 Tab（超过 1 个分类时显示） */}
      {categories.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-line pb-4">
          <button
            type="button"
            onClick={() => {
              setCat("");
              setVisibleCount(PAGE_SIZE);
              updateParams({ cat: { value: "", omitWhen: "" } });
            }}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
              !cat
                ? "bg-ink text-white"
                : "bg-surface text-ink-soft hover:bg-primary-soft hover:text-primary"
            }`}
          >
            全部分类
          </button>
          {categories.map((slug) => {
            const active = cat === slug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => {
                  setCat(slug);
                  setVisibleCount(PAGE_SIZE);
                  updateParams({ cat: { value: slug, omitWhen: "" } });
                }}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-ink text-white"
                    : "bg-surface text-ink-soft hover:bg-primary-soft hover:text-primary"
                }`}
              >
                {categoryLabels?.[slug] || slug}
              </button>
            );
          })}
        </div>
      )}

      {/* 标签筛选 chips */}
      <div className="mb-6 flex flex-wrap gap-2">
        {tags.map((t) => {
          const active = t === tag;
          return (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTag(t);
                setVisibleCount(PAGE_SIZE);
                updateParams({ tag: { value: t, omitWhen: "全部" } });
              }}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-primary text-white shadow-sm"
                  : "border border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
              }`}
            >
              {t}
            </button>
          );
        })}
      </div>

      {/* 结果统计 */}
      <div className="mb-6 flex items-center justify-between text-sm text-muted">
        <span>共 {filtered.length} 个项目</span>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-primary hover:underline"
          >
            重置筛选
          </button>
        )}
      </div>

      {/* 卡片网格 */}
      {visibleProjects.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {visibleProjects.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                categoryLabels={categoryLabels}
              />
            ))}
          </div>

          {hasMore && (
            <div className="mt-10 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                className="rounded-xl border border-line bg-surface px-6 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-primary hover:text-primary"
              >
                加载更多（还有 {filtered.length - visibleCount} 个项目）
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-line-strong py-16 text-center">
          <div className="font-display text-4xl text-muted">🔍</div>
          <p className="mt-3 text-ink-soft">没有找到匹配的项目</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary"
          >
            清空筛选条件
          </button>
        </div>
      )}
    </section>
  );
}
