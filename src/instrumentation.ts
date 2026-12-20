import type { Instrumentation } from "next";

/**
 * Next.js 服务端启动钩子与全局未捕获请求错误上报（设计基线 11.1）。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startObservabilityCollector } = await import(
      "@/lib/observability/collector"
    );
    const { observeHttp } = await import("@/lib/observability/access");
    observeHttp();
    startObservabilityCollector();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context
) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const [{ logger }, { generateRequestId }] =
      await Promise.all([
        import("@/lib/observability/logger"),
        import("@/lib/observability/config"),
      ]);

    const rawHeader = request.headers["x-request-id"];
    const requestId =
      (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) ||
      generateRequestId();

    const digest =
      typeof err === "object" && err !== null && "digest" in err
        ? String((err as { digest?: unknown }).digest)
        : undefined;

    logger.error(`服务端请求异常: ${request.method} ${context.routePath}`, {
      component: "next-server",
      eventType: "http.unhandled_error",
      requestId,
      error: err,
      extra: {
        method: request.method,
        path: context.routePath,
        routePath: context.routePath,
        routeType: context.routeType,
        renderSource: context.renderSource,
        digest,
      },
    });

  } catch {
    // 观测代码绝不反噬主请求
  }
};
