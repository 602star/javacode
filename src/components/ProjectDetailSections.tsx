import type { ProjectDetail } from "@/lib/detail";

// 前台项目详情页的内容模块（公开可见，与交付内容无关）
export default function ProjectDetailSections({
  detail,
  embedded = false,
}: {
  detail: ProjectDetail;
  /** 后台编辑器内嵌预览时为 true：取消顶部外边距与 sticky top-[4.25rem] 偏移，避免悬浮遮挡卡片 */
  embedded?: boolean;
}) {
  const {
    techStack,
    versions,
    features,
    highlights,
    included,
    topics,
    difficulty,
    targetAudience = [],
    suitableFor = [],
    deliverablesFormat = [],
    notes,
    faqs = [],
  } = detail;

  const trimmedNotes = notes?.trim() || "";
  const validFaqs = faqs.filter((f) => f.q.trim() || f.a.trim());
  const hasBottomCards =
    included.length > 0 || topics.length > 0 || deliverablesFormat.length > 0;

  const nothing =
    techStack.length === 0 &&
    versions.length === 0 &&
    features.length === 0 &&
    highlights.length === 0 &&
    !hasBottomCards &&
    !difficulty &&
    targetAudience.length === 0 &&
    suitableFor.length === 0 &&
    !trimmedNotes &&
    validFaqs.length === 0;
  if (nothing) return null;

  const hasOverview = Boolean(
    difficulty || targetAudience.length > 0 || suitableFor.length > 0
  );
  const toc: Array<{ id: string; label: string }> = [];
  if (hasOverview) toc.push({ id: "sec-overview", label: "选型概览" });
  if (techStack.length > 0) toc.push({ id: "sec-tech", label: "技术栈" });
  if (versions.length > 0) toc.push({ id: "sec-versions", label: "软件版本" });
  if (features.length > 0) toc.push({ id: "sec-features", label: "功能模块" });
  if (highlights.length > 0) toc.push({ id: "sec-highlights", label: "核心亮点" });
  if (included.length > 0) toc.push({ id: "sec-included", label: "资料包含" });
  if (topics.length > 0) toc.push({ id: "sec-topics", label: "适用选题" });
  if (deliverablesFormat.length > 0)
    toc.push({ id: "sec-deliverables", label: "交付物形态" });
  if (trimmedNotes) toc.push({ id: "sec-notes", label: "补充说明" });
  if (validFaqs.length > 0) toc.push({ id: "sec-faqs", label: "售前问答" });

  return (
    <div className={embedded ? "space-y-8" : "mt-14 space-y-10"}>
      {/* 快速锚点目录（超过 2 个模块时显示） */}
      {toc.length >= 2 && (
        <nav
          aria-label="详情内容目录"
          className={
            embedded
              ? "flex items-center gap-2 overflow-x-auto rounded-xl border border-line bg-bg px-3 py-2"
              : "sticky top-[4.25rem] z-20 -mx-1 flex items-center gap-2 overflow-x-auto rounded-xl border border-line bg-bg/90 px-3 py-2 backdrop-blur-md"
          }
        >
          <span className="shrink-0 text-xs font-medium text-muted">目录</span>
          {toc.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-primary-soft hover:text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>
      )}

      {/* 选型概览：难度 / 适用人群 / 适用专业 */}
      {hasOverview && (
        <section
          id="sec-overview"
          className="scroll-mt-28 rounded-2xl border border-line bg-surface p-5"
        >
          <div className="flex flex-wrap items-center gap-4">
            {difficulty && (
              <span className="rounded-lg bg-primary-soft px-3 py-1.5 text-sm font-semibold text-primary">
                难度 · {difficulty}
              </span>
            )}
            {suitableFor.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">适用专业</span>
                {suitableFor.map((s, i) => (
                  <span
                    key={i}
                    className="rounded-md border border-line px-2 py-1 text-xs text-ink-soft"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
          {targetAudience.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {targetAudience.map((t, i) => (
                <li key={i} className="flex gap-2 text-sm leading-relaxed">
                  <span className="text-primary">•</span>
                  <span className="text-ink-soft">{t}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 技术栈 */}
      {techStack.length > 0 && (
        <section id="sec-tech" className="scroll-mt-28">
          <SectionTitle>技术栈</SectionTitle>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {techStack.map((t, i) => (
              <div
                key={i}
                className="rounded-xl border border-line bg-surface p-4"
              >
                {t.label && (
                  <div className="text-xs font-semibold text-primary">
                    {t.label}
                  </div>
                )}
                <div className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink-soft">
                  {t.value}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 软件版本 */}
      {versions.length > 0 && (
        <section id="sec-versions" className="scroll-mt-28">
          <SectionTitle>软件版本</SectionTitle>
          <div className="mt-4 flex flex-wrap gap-2">
            {versions.map((v, i) => (
              <span
                key={i}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-soft"
              >
                {v}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* 功能模块 */}
      {features.length > 0 && (
        <section id="sec-features" className="scroll-mt-28">
          <SectionTitle>功能模块</SectionTitle>
          <div className="mt-4 space-y-4">
            {features.map((f, i) => (
              <div
                key={i}
                className="rounded-2xl border border-line bg-surface p-5"
              >
                {f.group && (
                  <h3 className="font-display text-lg font-semibold text-ink">
                    {f.group}
                  </h3>
                )}
                {f.desc && (
                  <p className="mt-1 text-sm text-muted">{f.desc}</p>
                )}
                <ul className="mt-3 space-y-1.5">
                  {f.items.map((item, j) => (
                    <li key={j} className="flex gap-2 text-sm leading-relaxed">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      <span className="text-ink-soft">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 核心亮点 */}
      {highlights.length > 0 && (
        <section id="sec-highlights" className="scroll-mt-28">
          <SectionTitle>核心亮点</SectionTitle>
          <ol className="mt-4 space-y-3">
            {highlights.map((h, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
                  {i + 1}
                </span>
                <span className="text-sm leading-relaxed text-ink-soft">
                  {h}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 资料包含 / 适用选题方向 / 交付物形态 */}
      {hasBottomCards && (
        <div className="grid gap-6 sm:grid-cols-2">
          {included.length > 0 && (
            <section
              id="sec-included"
              className="scroll-mt-28 rounded-2xl border border-line bg-surface p-5"
            >
              <h2 className="font-display text-lg font-semibold text-ink">
                资料包含
              </h2>
              <ul className="mt-3 space-y-2">
                {included.map((it, i) => (
                  <li key={i} className="flex gap-2 text-sm leading-relaxed">
                    <span className="text-success">✓</span>
                    <span className="text-ink-soft">{it}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {topics.length > 0 && (
            <section
              id="sec-topics"
              className="scroll-mt-28 rounded-2xl border border-line bg-surface p-5"
            >
              <h2 className="font-display text-lg font-semibold text-ink">
                适用选题方向
              </h2>
              <ul className="mt-3 space-y-2">
                {topics.map((it, i) => (
                  <li key={i} className="flex gap-2 text-sm leading-relaxed">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-soft/50" />
                    <span className="text-ink-soft">{it}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {deliverablesFormat.length > 0 && (
            <section
              id="sec-deliverables"
              className="scroll-mt-28 rounded-2xl border border-line bg-surface p-5"
            >
              <h2 className="font-display text-lg font-semibold text-ink">
                交付物形态
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {deliverablesFormat.map((it, i) => (
                  <span
                    key={i}
                    className="rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-ink-soft"
                  >
                    {it}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 补充说明（演示账号 / 部署提示 / 特别说明） */}
      {trimmedNotes && (
        <section id="sec-notes" className="scroll-mt-28">
          <SectionTitle>补充说明</SectionTitle>
          <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink-soft">
              {trimmedNotes}
            </p>
          </div>
        </section>
      )}

      {/* 项目级售前问答（Q&A） */}
      {validFaqs.length > 0 && (
        <section id="sec-faqs" className="scroll-mt-28">
          <SectionTitle>售前常见问答（Q&amp;A）</SectionTitle>
          <div className="mt-4 space-y-2.5">
            {validFaqs.map((item, idx) => (
              <details
                key={idx}
                open={idx === 0}
                className="group rounded-2xl border border-line bg-surface transition-colors open:border-primary/40"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 text-sm font-medium text-ink">
                  <span className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary-soft text-xs font-bold text-primary">
                      Q
                    </span>
                    <span>{item.q || "未填写问题"}</span>
                  </span>
                  <span className="shrink-0 text-muted transition-transform group-open:rotate-180">
                    ▾
                  </span>
                </summary>
                <div className="border-t border-line/70 px-5 py-3.5 text-sm leading-relaxed text-ink-soft">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-success/10 text-xs font-bold text-success">
                      A
                    </span>
                    <p className="whitespace-pre-line">{item.a}</p>
                  </div>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2.5 font-display text-2xl font-semibold text-ink">
      <span className="h-5 w-1 rounded-full bg-primary" />
      {children}
    </h2>
  );
}
