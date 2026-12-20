import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 允许开发模式下通过本机 IP / 局域网 IP / .local 访问，避免 /_next/static 被跨源拦截导致前端无法水合
  allowedDevOrigins: [
    "127.0.0.1",
    "192.168.*.*",
    "10.*.*.*",
    "172.*.*.*",
    "*.local",
  ],
  // 原生模块不参与打包，运行时从 node_modules 加载
  serverExternalPackages: ["better-sqlite3", "ip2region"],
  outputFileTracingIncludes: { "/*": ["./node_modules/ip2region/data/**", "./node_modules/ip2region/dist/cjs/**"] },
  // 独立产物：部署时无需带完整 node_modules，显著减小体积
  output: "standalone",
  // 不要把本地数据库、交付文件及源码/运维脚本打进产物：
  // 否则构建机上的账号/数据或源码会随镜像分发出去，部署时应从空库开始。
  outputFileTracingExcludes: {
    "*": [
      "./data/**",
      "./storage/**",
      "./src/**",
      "./tests/**",
      "./scripts/**",
      "./deploy/**",
      "./docker-compose*.yml",
    ],
  },
  experimental: {
    // /api/admin 经 proxy 时请求体默认只缓冲 10MB；分片上传单片 80MB（Cloudflare 单请求上限 100MB）
    proxyClientMaxBodySize: "100mb",
  },
  // 全局安全响应头
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
