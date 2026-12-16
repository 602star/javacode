/**
 * PM2 进程配置（VPS / 物理机部署）
 *
 * 用法：
 *   pm2 start ecosystem.config.js
 *   pm2 save && pm2 startup     # 开机自启
 *
 * 注意：SQLite 为单写者模型，请勿改成 cluster 多实例，
 * 否则并发写会触发 SQLITE_BUSY。需要横向扩展请先迁移到 PostgreSQL/MySQL。
 */
module.exports = {
  apps: [
    {
      name: "codenice",
      cwd: __dirname,
      // 用 next start（工作目录 = 项目根），这样 data/ 与 storage/ 解析正确。
      // 不用 .next/standalone/server.js：该产物会 process.chdir(__dirname)，
      // 使工作目录变成 .next/standalone/，数据库会落到 .next/ 里被下次构建清掉。
      // Next 会为此打印一条 "next start does not work with output: standalone"
      // 警告，但功能正常；若确实要跑 standalone 产物，请像 Dockerfile 那样
      // 把它当作部署根，并把 data/ storage/ 挂到该根下。
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3789",
      instances: 1,
      exec_mode: "fork",

      env: {
        NODE_ENV: "production",
        PORT: "3789",
        // 生产环境推荐显式设置；留空时会自动生成并持久化至 data/.session-secret（重启不失效）
        // ADMIN_SESSION_SECRET: "请填入 32 字节随机串",
      },

      max_memory_restart: "512M",
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,

      error_file: "logs/pm2-error.log",
      out_file: "logs/pm2-out.log",
      merge_logs: true,
      time: true,
    },
  ],
};
