import type { Instrumentation } from "next";

/**
 * Next.js 服务端启动钩子与全局未捕获请求错误上报（设计基线 11.1）。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startObservabilityCollector } = await import(
      "@/lib/observability/collector"
    );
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
    const [{ logger }, { httpMetrics }, { generateRequestId }] =
      await Promise.all([
        import("@/lib/observability/logger"),
        import("@/lib/observability/http-metrics"),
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

    logger.error(`服务端请求异常: ${request.method} ${request.path}`, {
      component: "next-server",
      eventType: "http.unhandled_error",
      requestId,
      error: err,
      extra: {
        method: request.method,
        path: request.path,
        routePath: context.routePath,
        routeType: context.routeType,
        renderSource: context.renderSource,
        digest,
      },
    });

    httpMetrics.record({
      method: request.method || "GET",
      path: request.path || context.routePath || "/",
      status: 500,
      durationMs: 0,
      requestId,
      errorCode: digest || "UNHANDLED_SERVER_ERROR",
      message: err instanceof Error ? err.message : String(err),
    });
  } catch {
    // 观测代码绝不反噬主请求
  }
};
