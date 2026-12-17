"use client";

import { useEffect } from "react";
import Link from "next/link";

/**
 * 全局错误边界（根布局下）。
 *
 * 此前没有任何 error.tsx：任一服务端组件抛错（数据库异常、远程资源问题）
 * 都会落到 Next 默认错误页，生产环境只显示 "Application error"，
 * 用户无路可走也无处上报。这里提供重试入口。
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] 页面渲染失败", error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-24 text-center sm:px-6">
      <div className="font-display text-5xl">😵</div>
      <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
        页面出错了
      </h1>
      <p className="mt-3 text-ink-soft">
        服务器暂时无法完成这次请求，请稍后重试。
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-xs text-muted">
          错误编号：{error.digest}
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={reset}
          className="rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors hover:bg-primary-hover"
        >
          重试
        </button>
        <Link
          href="/"
          className="rounded-lg border border-line bg-surface px-6 py-3 font-semibold text-ink transition-colors hover:border-primary hover:text-primary"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
