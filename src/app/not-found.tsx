import Link from "next/link";

/**
 * 404 页。
 *
 * 此前项目里没有任何 not-found.tsx，notFound() 会落到 Next 默认页：
 * 无站点 header/footer，且 <html> 没有 lang 属性（WCAG 3.1.1 不达标）。
 * 这里给出带品牌感、可返回首页的自定义 404。
 */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-24 text-center sm:px-6">
      <div className="font-display text-6xl font-semibold text-primary">404</div>
      <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
        页面不存在
      </h1>
      <p className="mt-3 text-ink-soft">
        链接可能已失效，或该项目已下架。
      </p>
      <Link
        href="/"
        className="mt-6 inline-block rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors hover:bg-primary-hover"
      >
        返回首页
      </Link>
    </div>
  );
}
