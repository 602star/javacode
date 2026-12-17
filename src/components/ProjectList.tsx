"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ProjectCardData } from "@/lib/projects";
import { SORT_OPTIONS } from "@/lib/constants";
import { INFRA_ORDER, scoreProjectSearch } from "@/lib/project-search";
import { resolveProjectPrice } from "@/lib/promo";
import ProjectCard from "@/components/ProjectCard";

const PAGE_SIZE = 12;
const DIFFICULTIES = ["入门", "进阶", "高级"] as const;
const JDK_ORDER = ["JDK 8", "JDK 11", "JDK 17", "JDK 21"] as const;
const SB_ORDER = ["Spring Boot 2", "Spring Boot 3", "Spring Boot 4"] as const;

function parsePriceNum(v?: string): number {
  if (!v) return Number.POSITIVE_INFINITY;
  const m = String(v).match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
}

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
  const initialJdk = searchParams.get("jdk") || "";
  const initialSb = searchParams.get("sb") || "";
  const initialInfra = (searchParams.get("infra") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const initialQ = searchParams.get("q") || "";
  const initialSort = searchParams.get("sort") || "latest";
  const initialDemo = searchParams.get("demo") === "1";
  const initialVideo = searchParams.get("video") === "1";

  const [tag, setTag] = useState(initialTag);
  const [cat, setCat] = useState(initialCat);
  const [diff, setDiff] = useState(initialDiff);
  const [jdk, setJdk] = useState(initialJdk);
  const [sb, setSb] = useState(initialSb);
  const [selectedInfra, setSelectedInfra] = useState<string[]>(initialInfra);
  const [onlyDemo, setOnlyDemo] = useState(initialDemo);
  const [onlyVideo, setOnlyVideo] = useState(initialVideo);
  const [query, setQuery] = useState(initialQ);
  const [sort, setSort] = useState(initialSort);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchParamsKey = searchParams.toString();

  // 当 URL 参数变化时（例如浏览器前进/后退或点击标签/头部链接），同步筛选状态
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const sp = new URLSearchParams(searchParamsKey);
      setTag(sp.get("tag") || "全部");
      setCat(sp.get("cat") || "");
      setDiff(sp.get("diff") || "");
      setJdk(sp.get("jdk") || "");
      setSb(sp.get("sb") || "");
      setSelectedInfra(
        (sp.get("infra") || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
      setQuery(sp.get("q") || "");
      setSort(sp.get("sort") || "latest");
      setOnlyDemo(sp.get("demo") === "1");
      setOnlyVideo(sp.get("video") === "1");
      setVisibleCount(PAGE_SIZE);
    });
    return () => {
      cancelled = true;
    };
  }, [searchParamsKey]);

  // 组件卸载时清理防抖定时器
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, []);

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

  // Java / Spring Boot 版本与基础设施（自动从当前已发布项目聚合，无数据则不展示）
  const availableJdks = useMemo(() => {
    const used = new Set(projects.flatMap((p) => p.javaVersions ?? []));
    return JDK_ORDER.filter((v) => used.has(v));
  }, [projects]);

  const availableSbs = useMemo(() => {
    const used = new Set(projects.flatMap((p) => p.springBootVersions ?? []));
    return SB_ORDER.filter((v) => used.has(v));
  }, [projects]);

  const availableInfra = useMemo(() => {
    const used = new Set(projects.flatMap((p) => p.infra ?? []));
    return INFRA_ORDER.filter((v) => used.has(v));
  }, [projects]);

  const hasTechFacets =
    availableJdks.length > 0 ||
    availableSbs.length > 0 ||
    availableInfra.length > 0;

  // 标签顺序由后台维护（knownTags），仅展示当前有项目在用的标签；
  // 未登记在标签库中的（历史数据）排在末尾，不丢失。
  const tags = useMemo(() => {
    const used = new Set(projects.flatMap((p) => p.tags));
    const ordered = knownTags.filter((t) => used.has(t));
    const rest = Array.from(used).filter((t) => !knownTags.includes(t));
    return ["全部", ...ordered, ...rest];
  }, [projects, knownTags]);

  // 更新 URL 参数（保持可分享/可刷新）；omitWhen 为默认值时删除该参数
  const updateParams = (
    updates: Record<string, { value: string; omitWhen?: string }>
  ) => {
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

  const toggleInfra = (name: string) => {
    const next = selectedInfra.includes(name)
      ? selectedInfra.filter((x) => x !== name)
      : [...selectedInfra, name];
    setSelectedInfra(next);
    setVisibleCount(PAGE_SIZE);
    updateParams({ infra: { value: next.join(","), omitWhen: "" } });
  };

  useEffect(() => {
    if (!compareOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCompareOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compareOpen]);

  const filtered = useMemo(() => {
    const hasQuery = Boolean(query.trim());
    const scored: Array<{ project: ProjectCardData; score: number }> = [];

    for (const p of projects) {
      if (cat && p.category !== cat) continue;
      if (diff && p.difficulty !== diff) continue;
      if (tag !== "全部" && !p.tags.includes(tag)) continue;
      if (jdk && !(p.javaVersions ?? []).includes(jdk)) continue;
      if (sb && !(p.springBootVersions ?? []).includes(sb)) continue;
      if (
        selectedInfra.length > 0 &&
        !selectedInfra.every((inf) => (p.infra ?? []).includes(inf))
      ) {
        continue;
      }
      if (onlyDemo && !p.hasDemo) continue;
      if (onlyVideo && !p.hasVideo) continue;

      const score = hasQuery ? scoreProjectSearch(p, query) : 1;
      if (score <= 0) continue;
      scored.push({ project: p, score });
    }

    if (sort === "hot") {
      scored.sort((a, b) => b.project.views - a.project.views);
    } else if (sort === "price_asc") {
      scored.sort(
        (a, b) =>
          parsePriceNum(resolveProjectPrice(a.project).currentPrice) -
          parsePriceNum(resolveProjectPrice(b.project).currentPrice)
      );
    } else if (sort === "price_desc") {
      scored.sort((a, b) => {
        const pa = parsePriceNum(resolveProjectPrice(a.project).currentPrice);
        const pb = parsePriceNum(resolveProjectPrice(b.project).currentPrice);
        const va = Number.isFinite(pa) ? pa : -1;
        const vb = Number.isFinite(pb) ? pb : -1;
        return vb - va;
      });
    } else if (hasQuery) {
      // 有搜索词时优先按相关性排序，同分再按置顶权重与更新时间
      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const diffSort =
          (b.project.sortOrder || 0) - (a.project.sortOrder || 0);
        if (diffSort !== 0) return diffSort;
        return b.project.updatedAt.localeCompare(a.project.updatedAt);
      });
    } else {
      // 默认按置顶权重 DESC -> updatedAt DESC
      scored.sort((a, b) => {
        const diffSort =
          (b.project.sortOrder || 0) - (a.project.sortOrder || 0);
        if (diffSort !== 0) return diffSort;
        return b.project.updatedAt.localeCompare(a.project.updatedAt);
      });
    }

    return scored.map((s) => s.project);
  }, [
    cat,
    diff,
    tag,
    jdk,
    sb,
    selectedInfra,
    onlyDemo,
    onlyVideo,
    query,
    sort,
    projects,
  ]);

  const visibleProjects = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > visibleCount;

  const hasActiveFilters = Boolean(
    cat ||
      diff ||
      tag !== "全部" ||
      jdk ||
      sb ||
      selectedInfra.length > 0 ||
      onlyDemo ||
      onlyVideo ||
      query.trim() ||
      sort !== "latest"
  );

  const resetFilters = () => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setCat("");
    setDiff("");
    setTag("全部");
    setJdk("");
    setSb("");
    setSelectedInfra([]);
    setOnlyDemo(false);
    setOnlyVideo(false);
    setQuery("");
    setSort("latest");
    setVisibleCount(PAGE_SIZE);
    updateParams({
      cat: { value: "", omitWhen: "" },
      diff: { value: "", omitWhen: "" },
      tag: { value: "全部", omitWhen: "全部" },
      jdk: { value: "", omitWhen: "" },
      sb: { value: "", omitWhen: "" },
      infra: { value: "", omitWhen: "" },
      demo: { value: "", omitWhen: "" },
      video: { value: "", omitWhen: "" },
      q: { value: "", omitWhen: "" },
      sort: { value: "latest", omitWhen: "latest" },
    });
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const compareProjects = useMemo(
    () =>
      compareIds
        .map((id) => projects.find((p) => p.id === id))
        .filter((p): p is ProjectCardData => Boolean(p)),
    [compareIds, projects]
  );

  return (
    <section id="projects" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      {/* 标题与搜索排序 */}
      <div className="mb-6 flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
            精选项目
          </h2>
          <p className="mt-2 text-ink-soft">
            支持多词搜索（如 Java17 SpringBoot3 Redis），或按技术栈、版本与基础设施筛选
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:shrink-0 lg:flex-nowrap">
          {/* 搜索框 */}
          <div className="relative flex-1 sm:flex-none">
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
              placeholder="搜项目或技术栈"
              aria-label="搜索项目"
              className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-8 text-sm text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:w-72 lg:w-80"
            />
            {query && (
              <button
                type="button"
                onClick={() => handleQueryChange("")}
                aria-label="清空搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-xs text-muted hover:text-ink"
              >
                ✕
              </button>
            )}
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
              className="shrink-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft focus:border-primary focus:outline-none"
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
            className="shrink-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-soft focus:border-primary focus:outline-none"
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
                ? "bg-ink text-surface"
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
                    ? "bg-ink text-surface"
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
      <div className="mb-4 flex flex-wrap gap-2">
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

      {/* 环境版本 & 基础设施筛选（按实际数据自动出现） */}
      {hasTechFacets && (
        <div className="mb-6 space-y-2.5 rounded-2xl border border-line bg-surface/60 px-4 py-3 text-xs">
          {(availableJdks.length > 0 || availableSbs.length > 0) && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {availableJdks.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-muted">Java 版本：</span>
                  <button
                    type="button"
                    onClick={() => {
                      setJdk("");
                      setVisibleCount(PAGE_SIZE);
                      updateParams({ jdk: { value: "", omitWhen: "" } });
                    }}
                    className={`rounded-md px-2 py-0.5 transition-colors ${
                      !jdk
                        ? "bg-ink text-surface"
                        : "bg-bg text-ink-soft hover:text-primary"
                    }`}
                  >
                    不限
                  </button>
                  {availableJdks.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        const next = jdk === v ? "" : v;
                        setJdk(next);
                        setVisibleCount(PAGE_SIZE);
                        updateParams({ jdk: { value: next, omitWhen: "" } });
                      }}
                      className={`rounded-md px-2 py-0.5 transition-colors ${
                        jdk === v
                          ? "bg-primary text-white"
                          : "bg-bg text-ink-soft hover:text-primary"
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              )}

              {availableSbs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-muted">Spring Boot：</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSb("");
                      setVisibleCount(PAGE_SIZE);
                      updateParams({ sb: { value: "", omitWhen: "" } });
                    }}
                    className={`rounded-md px-2 py-0.5 transition-colors ${
                      !sb
                        ? "bg-ink text-surface"
                        : "bg-bg text-ink-soft hover:text-primary"
                    }`}
                  >
                    不限
                  </button>
                  {availableSbs.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        const next = sb === v ? "" : v;
                        setSb(next);
                        setVisibleCount(PAGE_SIZE);
                        updateParams({ sb: { value: next, omitWhen: "" } });
                      }}
                      className={`rounded-md px-2 py-0.5 transition-colors ${
                        sb === v
                          ? "bg-primary text-white"
                          : "bg-bg text-ink-soft hover:text-primary"
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {availableInfra.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-muted">
                基础设施（可多选）：
              </span>
              {availableInfra.map((name) => {
                const active = selectedInfra.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => toggleInfra(name)}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      active
                        ? "border-primary bg-primary-soft font-medium text-primary"
                        : "border-line bg-bg text-ink-soft hover:border-primary/50 hover:text-primary"
                    }`}
                  >
                    {active ? `✓ ${name}` : name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 结果统计 + 演示快捷筛选 */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
        <div className="flex flex-wrap items-center gap-2">
          <span>共 {filtered.length} 个项目</span>
          <button
            type="button"
            onClick={() => {
              const next = !onlyDemo;
              setOnlyDemo(next);
              setVisibleCount(PAGE_SIZE);
              updateParams({ demo: { value: next ? "1" : "", omitWhen: "" } });
            }}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
              onlyDemo
                ? "border-primary bg-primary-soft font-medium text-primary"
                : "border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            🔗 有在线演示
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !onlyVideo;
              setOnlyVideo(next);
              setVisibleCount(PAGE_SIZE);
              updateParams({ video: { value: next ? "1" : "", omitWhen: "" } });
            }}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
              onlyVideo
                ? "border-primary bg-primary-soft font-medium text-primary"
                : "border-line bg-surface text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            ▶ 有演示视频
          </button>
        </div>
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
            {visibleProjects.map((p) => {
              const inCompare = compareIds.includes(p.id);
              const compareLimitReached = !inCompare && compareIds.length >= 3;
              return (
                <ProjectCard
                  key={p.id}
                  project={p}
                  categoryLabels={categoryLabels}
                  footerAction={
                    <button
                      type="button"
                      onClick={() => toggleCompare(p.id)}
                      disabled={compareLimitReached}
                      title={
                        compareLimitReached
                          ? "最多同时对比 3 个项目，请先取消已选项目"
                          : inCompare
                            ? "点击移出对比列表"
                            : "选择 2～3 个项目进行横向对比"
                      }
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        inCompare
                          ? "border-primary bg-primary-soft text-primary"
                          : "border-line bg-bg text-muted hover:border-primary hover:text-primary"
                      }`}
                    >
                      {inCompare ? "✓ 已选对比" : "+ 对比"}
                    </button>
                  }
                />
              );
            })}
          </div>

          {/* 底部对比浮条（移动端上移避开右下角悬浮客服按钮） */}
          {compareProjects.length > 0 && (
            <div className="fixed bottom-20 left-1/2 z-30 flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-2 gap-y-1.5 rounded-2xl border border-primary/40 bg-surface px-3 py-2 text-xs shadow-xl sm:bottom-5 sm:flex-nowrap sm:gap-3 sm:rounded-full sm:px-4">
              <span className="whitespace-nowrap font-medium text-ink">
                已选对比 ({compareProjects.length}/3)
                {compareProjects.length < 2 && (
                  <span className="ml-1 hidden font-normal text-muted sm:inline">
                    · 再选 1 个可对比
                  </span>
                )}
              </span>
              <button
                type="button"
                disabled={compareProjects.length < 2}
                title={
                  compareProjects.length < 2
                    ? "请至少选择 2 个项目（最多 3 个）开始对比"
                    : "打开项目横向对比表"
                }
                onClick={() => setCompareOpen(true)}
                className="shrink-0 rounded-full bg-primary px-3 py-1 font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40 sm:px-3.5"
              >
                开始横向对比
              </button>
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="shrink-0 px-1 text-muted hover:text-ink"
              >
                清空
              </button>
            </div>
          )}

          {/* 项目横向对比弹窗 */}
          {compareOpen && compareProjects.length >= 2 && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
              onClick={() => setCompareOpen(false)}
            >
              <div
                className="max-h-[85vh] w-full max-w-4xl overflow-auto rounded-2xl border border-line bg-surface p-6 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    ⚖️ 项目横向选型对比
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCompareOpen(false)}
                    className="rounded-lg p-1.5 text-muted hover:bg-bg hover:text-ink"
                  >
                    ✕
                  </button>
                </div>
                <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="w-28 py-2.5 font-medium text-muted">对比项</th>
                      {compareProjects.map((p) => (
                        <th key={p.id} className="px-3 py-2.5 font-semibold text-ink">
                          <Link
                            href={`/project/${p.id}`}
                            className="text-sm text-primary hover:underline"
                          >
                            {p.title}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-ink-soft">
                    <tr>
                      <td className="py-2.5 font-medium text-muted">价格</td>
                      {compareProjects.map((p) => {
                        const pi = resolveProjectPrice(p);
                        return (
                          <td key={p.id} className="px-3 py-2.5">
                            {pi.currentPrice ? (
                              <span className="inline-flex flex-wrap items-baseline gap-1.5">
                                <span
                                  className={`font-bold ${
                                    pi.isPromoActive ? "text-red-600" : "text-primary"
                                  }`}
                                >
                                  {pi.currentPrice}
                                </span>
                                {pi.originalPrice && (
                                  <span className="text-[11px] text-muted line-through">
                                    {pi.originalPrice}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="font-bold text-primary">咨询</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-muted">难度等级</td>
                      {compareProjects.map((p) => (
                        <td key={p.id} className="px-3 py-2.5">
                          {p.difficulty || "—"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-muted">Java / SpringBoot</td>
                      {compareProjects.map((p) => (
                        <td key={p.id} className="px-3 py-2.5">
                          {[...(p.javaVersions ?? []), ...(p.springBootVersions ?? [])].join(" · ") || "—"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-muted">基础设施/中间件</td>
                      {compareProjects.map((p) => (
                        <td key={p.id} className="px-3 py-2.5">
                          {(p.infra ?? []).join("、") || "—"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-muted">演示支持</td>
                      {compareProjects.map((p) => (
                        <td key={p.id} className="px-3 py-2.5">
                          {[
                            p.hasDemo ? "🔗 在线演示" : "",
                            p.hasVideo ? "▶ 视频演示" : "",
                          ]
                            .filter(Boolean)
                            .join(" / ") || "—"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-muted">技术标签</td>
                      {compareProjects.map((p) => (
                        <td key={p.id} className="px-3 py-2.5">
                          {p.tags.join(" · ") || "—"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-muted">热度 / 更新</td>
                      {compareProjects.map((p) => (
                        <td key={p.id} className="px-3 py-2.5">
                          {p.views.toLocaleString()} 浏览 · {p.updatedAt}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          )}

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
