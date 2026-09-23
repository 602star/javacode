"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ProjectCardData } from "@/lib/projects";
import { SORT_OPTIONS } from "@/lib/constants";
import ProjectCard from "@/components/ProjectCard";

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
  const initialQ = searchParams.get("q") || "";
  const initialSort = searchParams.get("sort") || "latest";

  const [tag, setTag] = useState(initialTag);
  const [query, setQuery] = useState(initialQ);
  const [sort, setSort] = useState(initialSort);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 标签顺序由后台维护（knownTags），仅展示当前有项目在用的标签；
  // 未登记在标签库中的（历史数据）排在末尾，不丢失。
  const tags = useMemo(() => {
    const used = new Set(projects.flatMap((p) => p.tags));
    const ordered = knownTags.filter((t) => used.has(t));
    const rest = Array.from(used).filter((t) => !knownTags.includes(t));
    return ["全部", ...ordered, ...rest];
  }, [projects, knownTags]);

  // 更新 URL 参数（保持可分享/可刷新）；omitWhen 为默认值时删除该参数
  const updateParams = (key: string, value: string, omitWhen?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value && value !== omitWhen) params.set(key, value);
    else params.delete(key);
    router.replace(`/?${params.toString()}`, { scroll: false });
  };

  // 搜索框：本地即时过滤，URL 防抖 300ms 更新
  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      updateParams("q", value, "");
    }, 300);
  };

  const filtered = useMemo(() => {
    let list = projects.filter((p) => {
      const matchTag = tag === "全部" || p.tags.includes(tag);
      const q = query.trim().toLowerCase();
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q));
      return matchTag && matchQ;
    });

    if (sort === "hot") list = [...list].sort((a, b) => b.views - a.views);
    // "latest" 默认按 updatedAt 降序
    else list = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return list;
  }, [tag, query, sort, projects]);

  return (
    <section id="projects" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      {/* 标题 */}
      <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
            精选项目
          </h2>
          <p className="mt-2 text-ink-soft">搜索项目或按技术栈筛选</p>
        </div>
        <div className="flex items-center gap-2">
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
          {/* 排序 */}
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              updateParams("sort", e.target.value, "latest");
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

      {/* 筛选 chips */}
      <div className="mb-8 flex flex-wrap gap-2">
        {tags.map((t) => {
          const active = t === tag;
          return (
            <button
              key={t}
              onClick={() => {
                setTag(t);
                updateParams("tag", t, "全部");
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
      <p className="mb-6 text-sm text-muted">共 {filtered.length} 个项目</p>

      {/* 卡片网格 */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              categoryLabels={categoryLabels}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-line-strong py-16 text-center">
          <div className="font-display text-4xl text-muted">🔍</div>
          <p className="mt-3 text-ink-soft">没有找到匹配的项目</p>
          <button
            onClick={() => {
              setTag("全部");
              setQuery("");
              updateParams("tag", "全部", "全部");
              updateParams("q", "", "");
            }}
            className="mt-4 rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary"
          >
            清空筛选条件
          </button>
        </div>
      )}
    </section>
  );
}