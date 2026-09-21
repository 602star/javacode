import Link from "next/link";
import { parseHeroStats } from "@/lib/settings";

// 把标题里的「实战项目」高亮（找不到则整句普通展示）
function HighlightedTitle({ text }: { text: string }) {
  const key = "实战项目";
  const idx = text.indexOf(key);
  if (idx < 0) return <>{text}</>;

  return (
    <>
      {text.slice(0, idx)}
      <span className="text-primary">{key}</span>
      {text.slice(idx + key.length)}
    </>
  );
}

export default function Hero({
  settings,
}: {
  settings: Record<string, string>;
}) {
  const stats = parseHeroStats(settings.hero_stats ?? "");

  return (
    <section className="relative overflow-hidden">
      {/* 光晕装饰 hero-orb */}
      <div
        aria-hidden
        className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-primary/10 blur-3xl"
      />
      <div
        aria-hidden
        className="absolute -right-16 top-10 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl"
      />

      <div className="relative mx-auto max-w-6xl px-4 py-20 text-center sm:px-6 sm:py-28">
        {/* 标签 */}
        {settings.hero_badge && (
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary-soft px-4 py-1.5 text-sm font-medium text-primary">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />
            {settings.hero_badge}
          </span>
        )}

        {/* 主标题 */}
        <h1 className="mx-auto mt-6 max-w-3xl font-display text-4xl font-semibold leading-tight text-ink sm:text-5xl md:text-6xl">
          <HighlightedTitle text={settings.hero_title ?? ""} />
        </h1>

        {/* 副标题 */}
        <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-ink-soft sm:text-lg">
          {settings.hero_subtitle}
        </p>

        {/* 行动按钮 */}
        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/#projects"
            className="w-full rounded-xl bg-primary px-7 py-3 text-base font-semibold text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-primary-hover sm:w-auto"
          >
            浏览项目
          </Link>
          <Link
            href="/#custom"
            className="w-full rounded-xl border border-line-strong bg-surface px-7 py-3 text-base font-semibold text-ink transition-all hover:-translate-y-0.5 hover:border-primary hover:text-primary sm:w-auto"
          >
            定制服务
          </Link>
        </div>

        {/* 数据统计 */}
        {stats.length > 0 && (
          <div className="mt-14 flex items-center justify-center gap-8 sm:gap-12">
            {stats.map((s) => (
              <div key={s.label} className="text-center">
                <div className="font-display text-2xl font-bold text-ink sm:text-3xl">
                  {s.n}
                </div>
                <div className="mt-1 text-sm text-muted">{s.label}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
