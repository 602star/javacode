import { Suspense } from "react";
import Hero from "@/components/Hero";
import ProjectList from "@/components/ProjectList";
import BundleShowcase from "@/components/BundleShowcase";
import ConsultModal from "@/components/ConsultModal";
import FaqSection from "@/components/FaqSection";
import { getProjects } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { getTags } from "@/lib/tags";
import { getCategoryLabels } from "@/lib/categories";
import { listFaqs } from "@/lib/faqs";
import { listBundles } from "@/lib/bundles";

// 项目与站点设置均由数据库驱动；页面壳（Header 用户区）还会读取会话 cookie
// 决定显示「登录」还是「我的兑换」，因此本页必须按请求动态渲染。
// 若后续要改成 ISR，需要先把用户区拆成独立的动态片段（PPR / Suspense）。
export const dynamic = "force-dynamic";

export default function Home() {
  const allProjects = getProjects();
  const s = getSettings();
  const tags = getTags();
  const categoryLabels = getCategoryLabels();
  const faqs = listFaqs(true).map((f) => ({ q: f.question, a: f.answer }));
  const bundles = listBundles({ onlyEnabled: true });

  return (
    <>
      <Hero settings={s} />

      {/* 项目列表（含搜索/筛选，用 Suspense 包裹 useSearchParams） */}
      <Suspense fallback={<ProjectSkeleton />}>
        <ProjectList
          projects={allProjects}
          tags={tags}
          categoryLabels={categoryLabels}
        />
      </Suspense>

      {/* 套餐合集展示区（仅在后台配置了启用且含 ≥2 个上架项目的套餐时展示） */}
      <BundleShowcase
        bundles={bundles}
        defaultPurchaseUrl={s.default_purchase_url}
        wechatQr={s.wechat_qr}
        groupQr={s.group_qr}
        contactText={s.contact_text}
      />

      {/* 定制服务区 */}
      <section id="custom" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="rounded-3xl bg-gradient-to-br from-primary to-primary-hover p-8 text-white sm:p-12">
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">
            {s.custom_title}
          </h2>
          <p className="mt-3 max-w-lg text-white/90">{s.custom_desc}</p>
          <ConsultModal
            wechatQr={s.wechat_qr}
            groupQr={s.group_qr}
            contactText={s.contact_text}
            bilibiliUrl={s.bilibili_url}
          />
        </div>
      </section>

      {/* 常见问题 */}
      <FaqSection items={faqs} />
    </>
  );
}

// 骨架屏（Suspense fallback）
function ProjectSkeleton() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div className="mb-8 h-9 w-40 animate-pulse rounded-lg bg-line" />
      <div className="mb-8 flex flex-wrap gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-8 w-16 animate-pulse rounded-full bg-line" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="overflow-hidden rounded-2xl border border-line bg-surface"
          >
            <div className="aspect-[16/10] animate-pulse bg-line" />
            <div className="space-y-3 p-4">
              <div className="h-5 w-2/3 animate-pulse rounded bg-line" />
              <div className="h-4 w-full animate-pulse rounded bg-line" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-line" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}