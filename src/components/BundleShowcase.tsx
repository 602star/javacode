import Link from "next/link";
import type { ProjectBundle } from "@/lib/bundles";
import PurchaseGuideModal from "@/components/PurchaseGuideModal";

export default function BundleShowcase({
  bundles,
  defaultPurchaseUrl,
  wechatQr,
  groupQr,
  contactText,
}: {
  bundles: ProjectBundle[];
  defaultPurchaseUrl?: string;
  wechatQr?: string;
  groupQr?: string;
  contactText?: string;
}) {
  if (bundles.length === 0) return null;

  return (
    <section
      id="bundles"
      className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6"
    >
      <div className="mb-8 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
            🎁 打包更划算
          </span>
          <h2 className="mt-3 font-display text-2xl font-semibold text-ink sm:text-3xl">
            超值套餐合集
          </h2>
          <p className="mt-1.5 text-sm text-ink-soft">
            一张套餐兑换码即可一次解锁多个精选项目源码与全套资料，适合毕设对比选型或系统进阶学习。
          </p>
        </div>
        <Link
          href="/redeem"
          className="shrink-0 text-sm font-medium text-primary hover:underline"
        >
          已有套餐兑换码？立即兑换 →
        </Link>
      </div>

      <div
        className={`grid grid-cols-1 gap-6 ${
          bundles.length >= 3 ? "lg:grid-cols-3" : "md:grid-cols-2"
        }`}
      >
        {bundles.map((b) => {
          const badgeText =
            b.badge ||
            (b.savingsAmount > 0 ? `立省 ¥${b.savingsAmount}` : null);
          const effectivePurchaseUrl =
            b.purchaseUrl || defaultPurchaseUrl || undefined;

          return (
            <div
              key={b.id}
              className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-6 shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-bg px-2 py-0.5 text-xs font-medium text-muted">
                        含 {b.projects.length} 个项目
                      </span>
                      {badgeText && (
                        <span className="rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600">
                          {badgeText}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2.5 font-display text-xl font-semibold text-ink">
                      {b.title}
                    </h3>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-display text-2xl font-bold text-primary">
                      {b.price}
                    </div>
                    {b.computedOriginalPrice && (
                      <div className="text-xs text-muted line-through">
                        原价 {b.computedOriginalPrice}
                      </div>
                    )}
                  </div>
                </div>

                {b.subtitle && (
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                    {b.subtitle}
                  </p>
                )}

                <div className="mt-4 space-y-2 rounded-xl border border-line bg-bg/70 p-3">
                  <div className="text-xs font-medium text-muted">
                    套餐包含以下项目（点击可查看详情）：
                  </div>
                  <ul className="space-y-1.5">
                    {b.projects.map((p) => (
                      <li key={p.id}>
                        <Link
                          href={`/project/${p.id}`}
                          className="group flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm transition-colors hover:bg-surface"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-ink group-hover:text-primary">
                            <span className="text-xs text-success">✓</span>
                            <span className="truncate font-medium">
                              {p.title}
                            </span>
                          </span>
                          {p.price && (
                            <span className="shrink-0 text-xs text-muted">
                              单买 {p.price}
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-5 space-y-2">
                <PurchaseGuideModal
                  projectId={`bundle-${b.id}`}
                  projectTitle={`【套餐】${b.title}`}
                  price={b.price}
                  purchaseUrl={effectivePurchaseUrl}
                  wechatQr={wechatQr}
                  groupQr={groupQr}
                  contactText={contactText}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
