# 启动脚本说明

本文件夹提供 macOS（`.command`）、Linux / macOS（`.sh`）与 Windows（`.bat`）启动脚本。

## 使用方式

### macOS（Finder 双击 / 终端）

| 脚本 | 说明 |
|------|------|
| `start-dev.command` | 开发模式：热更新，适合本地调试 |
| `start-prod.command` | 生产模式：构建 + 正式服务，适合部署/预览 |
| `backup-db.command` | 数据库单次备份 |

- 可直接在 Finder 中**双击** `.command` 文件运行（已配置可执行权限，自动识别 Homebrew / nvm / fnm / volta 的 Node.js，自动检测并清理跨平台依赖残留与端口占用）。
- 如提示"无法打开，因为来自身份不明的开发者"，可在右键菜单选择 **打开**，或在终端执行：

```bash
chmod +x scripts/*.command scripts/_common.sh
./scripts/start-dev.command
```

### Windows（CMD / 双击）

| 脚本 | 说明 |
|------|------|
| `start-dev.bat` | 开发模式：热更新，适合本地调试 |
| `start-prod.bat` | 生产模式：构建 + 正式服务，适合部署/预览 |

### Linux / macOS（终端）

```bash
# 首次使用需赋予可执行权限
chmod +x scripts/*.sh

# 开发模式
./scripts/start-dev.sh

# 生产模式
./scripts/start-prod.sh
```

## 说明

- 脚本会自动切换到项目根目录，无需手动 cd。
- 首次运行会自动安装依赖（`npm install`）。
- 启动后访问 http://localhost:3789 。
- 默认端口为 **3789**，在 `package.json` 的 `dev` / `start` 脚本中以 `-p 3789` 指定。
- 临时改用其他端口（不改文件）：

  ```bash
  npm run dev -- -p 5000      # 开发模式，改用 5000
  npm run start -- -p 5000    # 生产模式，改用 5000
  ```

  后出现的 `-p` 会覆盖默认值。

## 数据库备份

| 脚本 | 说明 |
|------|------|
| `backup-db.bat` / `backup-db.sh` | 单次备份，输出到 `data/backups/`，默认保留最近 30 份（`BACKUP_KEEP` 可调） |
| `backup-cron.sh` | 备份包装脚本（含日志与占用统计），供 cron 调用 |

备份使用 SQLite 在线备份 API，能正确处理 WAL 中未落盘的数据，比直接复制 `app.db` 可靠。

### 定时执行

**Linux（crontab）**

```bash
# 每天 03:30 备份
30 3 * * * /opt/codenice/scripts/backup-cron.sh >> /var/log/codenice-backup.log 2>&1
```

**Windows（任务计划程序）**

```powershell
# 创建每天 03:30 执行的任务
schtasks /create /tn "Codenice DB Backup" /tr "Z:\路径\scripts\backup-db.bat" /sc daily /st 03:30

# 立即测试一次
schtasks /run /tn "Codenice DB Backup"
```

> 提示：请同时备份 `storage/` 目录（站内托管的交付文件），它不在数据库里。

## 校验脚本

| 脚本 | 说明 |
|------|------|
| `verify-project-package.ts` | 验证「项目导入包」全链路：模板校验 → 脏数据容错 → 非法结构拒绝 → 真实导入 → 重复导入 → 导出往返。**会真实写库，跑完自动清理测试数据**，建议仅在开发库上运行 |

```bash
npx tsx scripts/verify-project-package.ts
```
