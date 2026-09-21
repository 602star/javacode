#!/usr/bin/env bash
# 数据库定时备份（供 cron 调用）
#
# 建议 crontab（每天 03:30）：
#   30 3 * * * /opt/codenice/scripts/backup-cron.sh >> /var/log/codenice-backup.log 2>&1
#
# 保留份数通过环境变量 BACKUP_KEEP 控制（默认 30）。

set -euo pipefail

cd "$(dirname "$0")/.."

echo "===== $(date '+%Y-%m-%d %H:%M:%S') 开始备份 ====="

if [ -f ".env.local" ]; then
  # 载入 BACKUP_KEEP 等可选变量
  set -a
  # shellcheck disable=SC1091
  . ./.env.local
  set +a
fi

node scripts/backup-db.mjs

# 备份目录占用情况
du -sh data/backups 2>/dev/null || true

echo "===== 备份结束 ====="
