/**
 * 详情页加载骨架。
 *
 * 详情页是 force-dynamic + 查库，导航时没有任何即时反馈；
 * 这里提供结构一致的骨架屏，避免白屏。
 */
export default function Loading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-6 h-4 w-48 animate-pulse rounded bg-line" />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <div className="aspect-[16/10] w-full animate-pulse rounded-2xl bg-line" />
        </div>
        <div className="space-y-4 lg:col-span-2">
          <div className="h-8 w-3/4 animate-pulse rounded bg-line" />
          <div className="h-4 w-full animate-pulse rounded bg-line" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-line" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-line" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-line" />
        </div>
      </div>
    </div>
  );
}
