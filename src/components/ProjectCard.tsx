import type { ReactNode } from "react";
import Link from "next/link";
import type { ProjectCardData } from "@/lib/projects";
import { resolveProjectPrice } from "@/lib/promo";
import ProjectCover from "@/components/ProjectCover";

const categoryBadge = (slug: string, labels?: Record<string, string>) => {
  const label = labels?.[slug] || slug;
  // 定制类分类用反色标签，其余用主色；未登记的分类也能安全降级
  const cls = slug === "custom" ? "bg-ink text-surface" : "bg-primary text-white";
  return { label, cls };
};

export default function ProjectCard({
  project,
  categoryLabels,
  footerAction,
}: {
  project: ProjectCardData;
  categoryLabels?: Record<string, string>;
  footerAction?: ReactNode;
}) {
  const badge = categoryBadge(project.category, categoryLabels);
  const priceInfo = resolveProjectPrice(project);

  return (
    <div className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-all hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg">
      <Link href={`/project/${project.id}`} className="flex flex-1 flex-col">
        <div className="relative">
          <ProjectCover project={project} />
          <span
            className={`absolute left-3 top-3 z-10 rounded-md px-2.5 py-1 text-xs font-semibold ${badge.cls}`}
          >
            {badge.label}
          </span>
          {priceInfo.currentPrice && (
            <span
              className={`absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold shadow-sm ${
                priceInfo.isPromoActive
                  ? "bg-red-600 text-white"
                  : "border border-line/70 bg-surface/95 text-primary backdrop-blur-sm"
              }`}
            >
              {priceInfo.isPromoActive && (
                <span className="text-[10px] font-medium opacity-90">特价</span>
              )}
              <span>{priceInfo.currentPrice}</span>
              {priceInfo.originalPrice && (
                <span className="text-[10px] font-normal line-through opacity-80">
                  {priceInfo.originalPrice}
                </span>
              )}
            </span>
          )}
        </div>

        {/* 内容 */}
        <div className="flex flex-1 flex-col p-4 pb-3 sm:p-5 sm:pb-3">
          <h3 className="font-display text-base font-semibold leading-snug text-ink sm:text-lg">
            {project.title}
          </h3>
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-soft">
            {project.summary}
          </p>

          {/* 技术栈标签 */}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {project.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-bg px-2 py-0.5 text-xs font-medium text-ink-soft"
              >
                {tag}
              </span>
            ))}
          </div>

          {/* 环境版本与基础设施轻量透出 */}
          {(() => {
            const envItems = [
              ...(project.javaVersions ?? []).slice(0, 1),
              ...(project.springBootVersions ?? []).slice(0, 1),
              ...(project.infra ?? []).slice(0, 3),
            ];
            if (envItems.length === 0) return null;
            return (
              <div className="mt-2.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
                {envItems.map((item, idx) => (
                  <span key={item}>
                    {idx > 0 && <span className="mr-1 opacity-50">·</span>}
                    {item}
                  </span>
                ))}
              </div>
            );
          })()}
        </div>
      </Link>

      {/* 底部信息与操作 */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-line/60 px-4 py-3 text-xs text-muted sm:px-5">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            👁 {project.views.toLocaleString()}
          </span>
          <span>{project.updatedAt}</span>
        </div>
        {footerAction}
      </div>
    </div>
  );
}