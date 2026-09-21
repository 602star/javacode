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
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3789",
      instances: 1,
      exec_mode: "fork",

      env: {
        NODE_ENV: "production",
        PORT: "3789",
        // 生产环境务必设置，否则重启后登录状态与下载凭证失效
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
