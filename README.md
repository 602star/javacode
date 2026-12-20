# 青戈技术小栈（codenice 风格项目资源站）

基于 **Next.js 16 + React 19 + Tailwind CSS 4 + SQLite** 的项目资源展示与兑换码交付系统。

前台展示项目，用户用兑换码兑换后可下载交付内容；后台管理项目、兑换码、用户、交付凭证与站点设置。

## 功能一览

### 前台
- 首页：Hero、公告栏、项目列表（搜索 / 技术栈与版本 / 标签筛选 / 排序，状态同步进 URL）、**项目横向对比器**、FAQ、定制服务区、悬浮客服、暗色模式
- 项目详情：封面 + **项目相册**（灯箱预览）、简介、可点击标签、浏览量、演示地址、B 站/直链 MP4 演示、**详情内容模块**、**更新日志（Changelog）**、**已购买家真实评价**、交付区块
- **账号体系**：注册 / 登录（支持回跳）/ 忘记与重置密码 / 退出，`/account`「我的兑换」（含续期进度、一键反馈失效/报错、收藏管理）
- 兑换页：支持单项目码、**套餐合集码**、**全站通兑码**；内置**自助查单 / 访客找回下载入口**（凭兑换码+邮箱或发卡订单号）
- SEO：`sitemap.xml`、`robots.txt`、动态页面级 metadata、**动态 OG 图**、绝对 URL JSON-LD 结构化数据
- 安全：全站安全响应头（含 CSP）、Next.js 16 `proxy.ts` 显式 CSRF Origin 校验、Range 续传防绕过、IP 黑名单
- 访问分析支持分钟、小时、每日趋势，展示来源、终端、地区、最近会话和项目转化。前台路由变化自动上报，启用 Do Not Track 时跳过访客埋点。
- 超管可在「日志管理 → 访问日志」检索正常请求、异常和慢请求。HTTP 请求包括接口、后台及爬虫，和前台页面浏览量的统计范围不同。
- 使用一方浏览器标识关联 30 分钟内的访问与商城操作，库内保存 HMAC 摘要。漏斗仅计算同一访客依次浏览、兑换并获取相同项目完整文件响应的记录。分段和外链单列，不能据此确认文件已保存。
- 地区优先使用可信反代提供的国家头，结合内置 ip2region 离线库识别省市。部署时将 TRUSTED_PROXIES 限定为实际代理并在代理覆盖客户端传入的转发头。访问日志仅保存脱敏网段，来源只记录主机名。
- 在「站点设置 → 监控与告警」调整保留天数。普通请求、异常与慢请求、会话明细默认分别保存 7、90、30 天，分钟、小时、每日汇总默认分别保存 7、90、365 天。升级前未采集的普通请求和会话轨迹无法补录。

### 后台（`/admin`）
| 模块 | 功能 |
| --- | --- |
| 仪表盘 | 项目 / 兑换码 / 访问 / 兑换 / 用户 / 下载统计，**收入估算（SQL 聚合）**，单项目转化漏斗，近 14 天趋势，热门页面，交付缺失提醒 |
| 项目管理 | 增删改查、批量上架/下架/改分类/改价/改限次/**定时上架**、草稿本地自动暂存；多文件/共享资源/多外链同时交付；更新日志（异步群发邮件）；JSON 导入导出 |
| 交付资源库 | 统一管理托管文件与共享资源，支持 500MB 分片上传与原地覆盖替换、批量重命名 |
| 分类与标签 | 分类增删改（删除前校验占用）；标签增删改，**重命名会同步更新所有项目上的同名标签** |
| 兑换码 | 单项目 / 套餐 / 全站通兑码批量生成与导入、发卡 API 订单号标注、未发卡库存筛选与 CSV 导出 |
| 财务对账 | 按日期/渠道统计成交额与项目收入排行，外部订单号 ↔ 兑换码 ↔ 凭证对账明细与 CSV 导出 |
| 交付凭证与续期 | 查看全部下载凭证，手动发放、**撤销 / 恢复 / 安全延期 / 重置次数**；续期审批（红点提醒 + 自定义天数/拒绝理由 + 邮件通知） |
| 兑换 / 下载 / 用户 / 邮件 | 兑换记录、下载审计、用户画像与管理员重置密码、邮件发件箱 |
| 可观测性与运维（超管） | 运行监控、访问分析、告警中心（Bark 推送）、定时外链死链巡检、在线备份与安全恢复、IP 黑名单、Web 一键自更新、操作审计日志、`Cmd+K` 全局速查 |
| 站点设置与管理员（超管） | 站点品牌/SMTP/发卡 API（密钥脱敏）/自动备份/外链巡检；三角色权限（**超级管理员 / 普通管理员 / 售后客服**） |

## 项目详情内容模块

项目详情页由 9 个可选的展示模块组成，在后台「项目管理 → 编辑 → 详情内容」中维护，存为 `projects.detail` 列的 JSON。留空的模块不会在前台渲染。

| 模块 | 结构 | 编辑方式 |
| --- | --- | --- |
| 技术栈 | 标签 + 说明 | 一行一组（如 `后端` / `Spring Boot 3.2`），支持多行说明 |
| 软件版本 | 字符串列表 | 每行一条（如 `JDK 21`） |
| 功能模块 | 分组（组名 + 说明 + 功能点） | 可添加多个分组，如「微信小程序 · 用户端」 |
| 核心亮点 | 字符串列表 | 每行一条，前台自动编号 |
| 资料包含 | 字符串列表 | 每行一条 |
| 适用选题方向 | 字符串列表 | 每行一条 |
| 难度等级 | 枚举（入门 / 进阶 / 高级） | 下拉选择，不选则不显示 |
| 适用人群 | 字符串列表 | 每行一条，如「计算机专业毕设」 |
| 适用专业 | 字符串列表 | 每行一条，如「软件工程」 |
| 交付物形态 | 字符串列表 | 每行一条，如「答辩 PPT」 |

> 后 4 项是面向买家选型的**决策辅助信息**，与交付内容相互独立；均为可选，留空即不渲染。
>
> 这些模块是**公开可见**的（用于介绍项目），与需要兑换才能看到的「交付内容」相互独立。
>
> 写入时会做容错规范化：非法结构、空项、对象类脏数据会被自动丢弃，不会导致页面报错。

## 项目文本的导入与导出（AI 友好）

后台「项目管理」页底部提供 **📥 导入 JSON** 与 **📤 导出 JSON**，用于批量生成与迁移项目文案。

模板文件：`public/templates/project-package-template.json`（后台可下载）。

### 设计要点

| 决策 | 说明 |
| --- | --- |
| **导入即新建** | 导入只会**新增**项目，绝不修改或覆盖已有项目；适合“有了新项目才导入”的流程 |
| **主键不由模板决定** | 模板里的 `sourceId` / `slug` 仅供人工对照与追踪，实际主键由后端生成，因此同一份 JSON 重复导入不会冲突（会产生新副本，并给出重名提示） |
| **顶层带词表** | 顶层 `categories` / `tags` 声明全站可用的分类与标签；项目引用了词表外的取值时，导入会自动补建 |
| **`detail` 与库内同构** | 模板的 `detail` 与 `lib/detail.ts` 的 `ProjectDetail` 一比一同构，导入直接过 `normalizeDetail`，导出→导入往返**零丢失** |
| **不含运行时数据** | 导出**不含** `views` 浏览量与 `created_at`；这些是线上运行数据，回灌会污染统计 |
| **交付内容整块可选** | 没有交付物时整个 `delivery` 块省略，而不是留一堆 `null` |

### 导入流程

1. 选择 JSON 文件 → 自动**预检**（只校验、不写库）
2. 预检报告按 **JSON 路径**指出问题，如 `projects[2].detail.techStack[1].value`
   - `error`：致命问题（如缺标题），必须修正
   - `warning`：非致命（如非法枚举、非法 URL 被丢弃），**不影响导入**
3. 确认后一次性写入；整批包在一个**事务**里，失败自动回滚，不留半成品
4. 返回逐项导入报告（成功 / 失败的每个项目 + 新增的分类与标签）

### 容错策略

结构级错误（`schemaVersion` 非法、`projects` 非数组、超过 500 项）直接拒绝整包；
单个项目的字段问题尽量降级为 `warning` 并继续，只有**缺少标题**这类无法补救的才计为 `error`。

例如这些都会被安全丢弃而非报错：危险协议 URL（`javascript:`）、越权交付路径（`../`）、
非法难度枚举、格式错误的日期、对象类脏数据。

## 兑换交付流程

1. 管理员在「项目管理」为项目配置**交付内容**，二选一：
   - **站内托管文件**（推荐）：上传 zip / rar / 7z / pdf 等（≤200MB），文件存放在 `storage/`（不在 `public` 下），只能凭凭证下载，网盘地址不外泄
   - **外部网盘地址** + 提取码：下载时由本站中转跳转，并记录下载行为
2. 管理员在「兑换码管理」生成或导入兑换码
3. 用户在 `/redeem` 输入兑换码（可选填邮箱）
4. 服务端核销兑换码，并写入一张**访问授权凭证**（`access_grants`）：
   - 未登录：凭证 token 写入本机 HttpOnly cookie（30 天）
   - 已登录：凭证同时绑定账号，**换设备/清缓存后仍可在「我的兑换」找回**
5. 用户通过 `/api/download/<token>` 下载，服务端逐次校验：是否被撤销 / 是否过期 / 是否超出次数上限

### 交付防护说明

| 能力 | 是否支持 |
| --- | --- |
| 未兑换用户看不到交付内容 | ✅ |
| 兑换后链接带随机凭证（不可猜测） | ✅ |
| 链接有效期（项目级覆盖站点默认，可设永久） | ✅ |
| 下载次数上限（0 = 不限） | ✅ |
| 管理员随时撤销 / 恢复 / 延期 | ✅ |
| 下载行为审计（谁、何时、什么 IP） | ✅ |
| 站内托管文件不外泄真实路径 | ✅ |
| **阻止买家转发链接** | ⚠️ 只能靠有效期 + 次数上限 + 撤销来限制 |
| **阻止买家转存外部网盘后二次分发** | ❌ 外链模式无法防止，建议改用站内托管 |

## 快速开始

```bash
npm install      # 安装依赖
npm run dev      # 开发模式 → http://localhost:3789
```

访问后台：<http://localhost:3789/admin>

**初始管理员账号：`admin`**，密码在首次启动时生成并打印到控制台（形如
`[security] 已创建初始超管账号：admin / <随机口令>`），请立即登录并修改。

> 也可在首次启动前用环境变量 `ADMIN_INITIAL_USERNAME` / `ADMIN_INITIAL_PASSWORD`
> （≥12 位）指定初始账号，避免口令出现在日志里。
>
> 不再内置 `admin123` 这类固定弱口令：任何空库（含 Docker 从空库启动）都会
> 得到一个弱口令超管，而超管可读取 SMTP 配置、审计日志与主机信息。

### 常用脚本

```bash
npm run dev            # 开发模式
npm run build          # 生产构建
npm start              # 生产启动
npm run lint           # 代码检查
```

临时换端口（不改文件）：`npm run dev -- -p 5000`

Windows / Linux 便捷脚本见 `scripts/`：

| 脚本 | 平台 | 说明 |
| --- | --- | --- |
| `scripts/start-dev.bat` / `.sh` | Windows / Linux·macOS | 开发模式启动 |
| `scripts/start-prod.bat` / `.sh` | Windows / Linux·macOS | 生产模式启动（先 build 再 start） |
| `scripts/backup-db.bat` / `.sh` | Windows / Linux·macOS | **数据库备份**，输出到 `data/backups/` |
| `scripts/backup-cron.sh` | Linux | 备份 + 日志输出，供 cron 调用 |

> 备份脚本使用 SQLite 在线备份 API，会正确处理 WAL 中未落盘的数据；默认保留最近 30 份，可通过 `BACKUP_KEEP` 调整。

### 定时备份

**Linux（crontab）**

```bash
# 每天 03:30
30 3 * * * /opt/codenice/scripts/backup-cron.sh >> /var/log/codenice-backup.log 2>&1
```

**Windows（任务计划程序）**

```powershell
schtasks /create /tn "Codenice DB Backup" /tr "Z:\路径\scripts\backup-db.bat" /sc daily /st 03:30
```

## 环境变量

复制 `.env.example` 为 `.env.local`（或部署平台同名变量）。

**业务配置已全部移到后台「站点设置」**，环境变量只保留必须在部署层提供的项：

| 变量 | 必需 | 说明 |
| --- | --- | --- |
| `ADMIN_SESSION_SECRET` | 生产推荐 | 后台会话、用户会话、下载凭证的签名密钥。**未设置时会在 `data/.session-secret` 自动生成并落盘一份随机密钥**（重启不失效）；删除该文件会导致所有登录与下载凭证失效。生成：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `BACKUP_KEEP` | 可选 | 备份保留份数，默认 30 |

> **关于限流**：接口限流取 `X-Forwarded-For` 的**最右段**。反向代理用
> `$proxy_add_x_forwarded_for`（追加）或 `$remote_addr`（覆写）时，
> 最右段都是代理看到的真实客户端地址。
>
> 若服务**直连公网**（前面没有代理），该头可被客户端伪造，按 IP 的限流
> 会被绕过——因此所有限流点都额外加了一道**不分 IP 的全站上限**作为兜底，
> 即使轮换假 IP 也无法获得无限尝试次数。要彻底解决，请在 Nginx 等
> 入口层再做一层限流。

> `NEXT_PUBLIC_SITE_URL`、`COOKIE_SECURE`、`SMTP_*` **已废弃，不再读取**。
> 这些配置统一在后台维护，保存后立即生效、无需重启：
>
> | 配置项 | 后台位置 |
> | --- | --- |
> | 站点地址（sitemap / OG / 邮件绝对链接） | 站点设置 → 品牌 → **站点地址** |
> | 会话 Cookie 强制 Secure | 站点设置 → 品牌 → **会话 Cookie 强制 Secure** |
> | SMTP 邮件发送（含忽略 SSL 证书校验） | 站点设置 → **邮件发送（SMTP）** |
> | 新兑换通知邮箱 / 下载有效期与次数上限 | 站点设置 → **通知与交付** |
>
> 站点地址留空时自动回退到当前访问域名；SMTP 未配置时邮件存入「邮件发件箱」但不实际发送。

## 数据与存储

| 路径 | 内容 | 是否 gitignore |
| --- | --- | --- |
| `data/app.db` | SQLite 数据库（WAL 模式），首次启动自动建表并写入示例数据 | ✅ |
| `data/.session-secret` | 未设置 `ADMIN_SESSION_SECRET` 时自动生成的会话密钥 | ✅ |
| `data/backups/` | 数据库备份 | ✅ |
| `storage/delivery/` | 站内托管的交付文件（源码包等） | ✅ |
| `public/covers/` | 封面图与相册图（上传限制 5MB，PNG/JPG/WEBP/GIF/AVIF） | — |

> **部署时请单独备份 `data/` 与 `storage/` 两个目录。**
>
> 交付文件不在 `public` 下，必须凭有效凭证经 `/api/download/<token>` 才能取到。

## 目录结构

```
src/
├── app/
│   ├── page.tsx                      # 首页（force-dynamic，后台改动立即生效）
│   ├── login/ register/ account/     # 前台账号与「我的兑换」
│   ├── project/[id]/                 # 项目详情（含交付区块 + OG 图）
│   ├── redeem/                       # 兑换页
│   ├── opengraph-image.tsx           # 站点 OG 图（动态生成）
│   ├── admin/
│   │   ├── (auth)/login/             # 后台登录
│   │   └── (dashboard)/              # 仪表盘/项目/分类标签/兑换码/记录/凭证/下载/用户/邮件/设置/日志/管理员
│   └── api/
│       ├── redeem/                   # 兑换（核销 + 发凭证 + 发邮件 + 通知管理员）
│       ├── download/[token]/         # 凭证下载（校验 + 计数 + 审计）
│       ├── user/                     # 注册 / 登录 / 退出 / 我的凭证
│       ├── health/                   # 健康检查（含数据库连通性）
│       ├── track/                    # 前台访问埋点
│       └── admin/                    # 后台 API
├── components/
│   ├── admin/                        # 后台 UI 组件
│   └── ...                           # 前台组件
└── lib/
    ├── db.ts            # SQLite 连接、建表、增量迁移、种子数据
    ├── secret.ts        # 会话签名密钥（跨 chunk 一致的单一来源）
    ├── cookie-secure.ts # 按请求真实协议判定 cookie 是否加 Secure
    ├── crypto.ts        # 密码哈希、后台会话、旧版凭证签名
    ├── session.ts       # 前台用户会话签发与校验
    ├── user-auth.ts     # 前台用户会话读取
    ├── users.ts         # 用户数据访问层
    ├── grants.ts        # 访问授权凭证（签发 / 校验 / 撤销 / 计数）
    ├── admin-log.ts     # 后台操作审计
    ├── settings.ts      # 站点设置读写
    ├── site-defaults.ts # 设置项默认值与字段元数据（客户端安全）
    ├── tags.ts          # 标签库（含重命名同步项目）
    ├── categories.ts    # 项目分类
    ├── project-input.ts # 后台项目表单 -> 数据库字段的统一解析与清洗
    ├── detail.ts        # 详情内容模块规范化
    ├── demo-content.ts  # 示例项目的演示内容（相册 / 详情 / 交付）
    ├── projects.ts      # 项目数据访问层
    ├── mailer.ts        # 邮件发送（SMTP，可选）+ 发件箱落库
    ├── rate-limit.ts    # 登录 / 兑换 / 注册限流
    └── og-font.ts       # OG 图中文字体加载（进程内缓存）
```

## 部署

### 方式一：Docker（推荐）

**生产环境使用后台自更新**，请先阅读[私有发布、首次安装和回滚说明](deploy/自更新.md)。超级管理员可在 `/admin/updates` 操作。以下命令供本地构建试运行，未配置私有更新源和签名公钥。

```bash
docker build -t codenice .
docker run -d --init --restart unless-stopped --name codenice \
  -p 3789:3789 \
  -v codenice_runtime:/app/runtime \
  -v $PWD/data:/app/data \
  -v $PWD/storage:/app/storage \
  codenice
```

镜像基于 `output: "standalone"` 独立产物，已在构建阶段剔除本地数据库，容器从空库启动。
内置 `HEALTHCHECK` 探测 `/api/livez`。请确保宿主机的 `data` 和 `storage` 目录可由容器 UID 1001 写入。重建时保留运行卷和两处业务目录。

> 站点地址、SMTP 等业务配置不再走环境变量，启动后到 `/admin/settings` 填写即可。

### 方式二：PM2（VPS / 物理机）

```bash
npm ci && npm run build
pm2 start ecosystem.config.js
pm2 save && pm2 startup
```

> ⚠️ 配置为 **单实例 fork 模式**。SQLite 是单写者模型，改成 cluster 多实例会引发 `SQLITE_BUSY`；需要横向扩展请先迁移数据库。
>
> PM2 用 `next start`（工作目录为项目根，`data/` 与 `storage/` 解析正确）。因为启用了 `output: "standalone"`，Next 会打印一条 `"next start" does not work with "output: standalone"` 警告，但服务功能正常。若确实要直接跑 `.next/standalone/server.js`，注意它会把工作目录切到 `.next/standalone/`，需要把 `data/`、`storage/` 挂到该目录下（Docker 镜像即按此方式组织）。

### 方式三：systemd

```bash
npm ci && npm run build
sudo cp deploy/codenice.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now codenice
```

### 手动启动

```bash
npm ci
npm run build
ADMIN_SESSION_SECRET=<你的密钥> npm start
```

推荐 Node.js 24（CI 与 Docker 镜像已统一使用 Node.js 24，本地需 Node.js 20 及以上）。

### 健康检查

`GET /api/health` 会实际查询数据库，正常返回 200，异常返回 503：

```json
{ "status": "ok", "uptimeSec": 1234, "dbLatencyMs": 2, "projects": 9, "time": "..." }
```

## 上线前检查清单

- [ ] 登录首次启动生成的随机初始超管账号并立即修改密码
- [ ] 再建一个备用超管，避免密码丢失后无法进入后台（见下方「管理员账号」）
- [ ] 设置 `ADMIN_SESSION_SECRET` 环境变量
- [ ] 前面有反向代理时，建议在 Nginx 层再加一道接口限流（应用内已有全站兜底）
- [ ] 在「站点设置 → 品牌」填写站点名、**站点地址**、Logo 字
- [ ] 在「站点设置」填写页脚、备案号、客服二维码、通知邮箱
- [ ] 需要发邮件时，在「站点设置 → 邮件发送（SMTP）」配置并用「发送测试邮件」验证
- [ ] 确认「站点设置 → 品牌 → 会话 Cookie 强制 Secure」为自动（除非反向代理未透传协议）
- [ ] 为所有已发布项目配置交付内容（仪表盘会提示未配置数量）
- [ ] 优先使用**站内托管文件**而非外网盘链接
- [ ] 按需收紧「站点设置 → 通知与交付」里的下载有效期与次数上限
- [ ] 配置 `data/` 与 `storage/` 定期备份
- [ ] 生产环境使用 HTTPS（会话 cookie 在 production 下为 `secure`）

## 管理员账号

后台「管理员」页面只有已登录的超管能进。如果唯一的超管密码丢失，
就只能手改数据库。因此建议：

1. 保留**至少两个超管**（后台「管理员」页可直接添加）
2. 或将备用超管的密码存在密码管理器里

万一完全进不去，用命令行工具抢救：

```bash
# 创建超管
npx tsx scripts/create-admin.ts backup '你的强密码'

# 用户名已存在时，用它重置密码
npx tsx scripts/create-admin.ts admin '新密码'

# 创建普通管理员（看不到系统设置 / 日志 / 管理员页）
npx tsx scripts/create-admin.ts ops '你的强密码' --role=admin
```

密码只从命令行参数读取，不会写入日志或落盘。工具执行后会提示当前
启用的超管数量。
