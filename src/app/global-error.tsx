"use client";

import Link from "next/link";

/**
 * 根布局级错误边界：当 error.tsx 也无法渲染（例如根布局自身出错）时兜底。
 * 必须自带 <html>/<body>，且不能依赖任何来自布局的样式上下文。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f9f6f1",
          color: "#3d3730",
          fontFamily:
            "system-ui,-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif",
        }}
      >
        <div style={{ maxWidth: 420, padding: 32, textAlign: "center" }}>
          <div style={{ fontSize: 40 }}>😵</div>
          <h1 style={{ margin: "16px 0 8px", fontSize: 20 }}>站点暂时不可用</h1>
          <p style={{ margin: 0, color: "#6b625a", lineHeight: 1.7, fontSize: 14 }}>
            应用启动时发生错误，请稍后重试。
          </p>
          {error.digest && (
            <p style={{ marginTop: 8, fontSize: 12, color: "#9a9084" }}>
              错误编号：{error.digest}
            </p>
          )}
          <div
            style={{
              marginTop: 20,
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 10,
            }}
          >
            <button
              onClick={reset}
              style={{
                padding: "10px 18px",
                borderRadius: 10,
                border: "none",
                background: "#e05c2a",
                color: "#fff",
                fontSize: 14,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              重试
            </button>
            <Link
              href="/"
              style={{
                padding: "10px 18px",
                borderRadius: 10,
                border: "1px solid #e2d9ce",
                background: "#fff",
                color: "#3d3730",
                fontSize: 14,
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              返回首页
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
