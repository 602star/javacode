import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 原生模块不参与打包，运行时从 node_modules 加载
  serverExternalPackages: ["better-sqlite3"],
  // 独立产物：部署时无需带完整 node_modules，显著减小体积
  output: "standalone",
  // 不要把本地数据库与交付文件打进产物：
  // 否则构建机上的账号/数据会随镜像分发出去，部署时应从空库开始。
  outputFileTracingExcludes: {
    "*": ["./data/**", "./storage/**"],
  },
};

export default nextConfig;
