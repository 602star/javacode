// 站点设置默认值（纯常量模块：无任何 Node/DB 依赖，可被客户端组件安全引用）

export const SETTING_DEFAULTS: Record<string, string> = {
  // 品牌
  site_name: "源仓",
  site_logo_text: "源",
  site_tagline: "精品原创计算机实战项目源码库",
  // 全站顶部公告栏
  announcement_enabled: "false",
  announcement_text: "",
  announcement_link: "",
  // 站点维护模式（开启后前台展示维护页，/admin 后台仍可访问）
  maintenance_enabled: "false",
  maintenance_message: "系统正在升级维护中，预计很快恢复，请稍后再访问。",
  // 首页 Hero
  hero_badge: "原创 · 实战 · 可运行",
  hero_title: "优质原创计算机实战项目资源平台",
  hero_subtitle:
    "适合直接找视频同款项目，也适合按 SpringBoot、Vue3、小程序等分类浏览，快速上手学习。",
  // 格式：数值|说明，多项用英文逗号分隔
  hero_stats: "100+|实战项目,38w+|视频播放,1.2w+|学习伙伴",
  // 页脚
  footer_desc: "专注优质原创计算机实战项目，让学习更高效。",
  footer_copyright: "仅供学习交流",
  icp_number: "京ICP备XXXXXXXX号",
  icp_link: "https://beian.miit.gov.cn/",
  bilibili_url: "https://space.bilibili.com/",
  wechat_qr: "",
  group_qr: "",
  contact_text: "扫码添加 / 进群",
  floating_contact_enabled: "true",
  // 定制服务区
  custom_title: "项目定制服务",
  custom_desc:
    "毕业设计、课程作业、企业原型…… 提供一对一项目定制，源码 + 文档 + 部署指导全程交付。",
  // 通知
  notify_email: "",
  // —— 站点地址（供 sitemap、OG、邮件里的绝对链接使用）——
  // 留空时自动回退到请求的 origin
  site_url: "",
  // —— 会话 cookie 的 Secure 标记 ——
  // auto = 按请求真实协议自动判定（推荐）；true / false 强制指定
  cookie_secure: "auto",
  // —— 邮件发送（SMTP）——
  smtp_host: "",
  smtp_port: "465",
  smtp_secure: "true",
  smtp_user: "",
  smtp_pass: "",
  smtp_from: "",
  // 忽略 TLS 证书校验（仅用于自建邮件服务器 / 内网证书不通配场景）
  smtp_ignore_ssl: "false",
  // 交付防护默认策略（0 = 不限制）
  download_expire_days: "30",
  download_max_downloads: "0",
  // 默认发卡/购买直达链接（项目未单独设置时回退使用）
  default_purchase_url: "",
  // 发卡平台自动领码 API
  issue_api_enabled: "false",
  issue_api_secret: "",
  // —— 可观测性与告警推送（Bark）——
  bark_enabled: "false",
  bark_url: "https://api.day.app",
  bark_device_key: "",
  // 可信反向代理 IP/前缀列表（英文逗号分隔；留空时保持原有 XFF 最右段策略）
  trusted_proxies: "",
  // 安全防护：后台安全入口（留空不拦截；设置后需通过 /admin-gate/<口令> 进入）与图形验证码
  admin_safe_path: "",
  captcha_enabled: "true",
  // 可观测性保留天数与采集频率
  obs_sampling_interval_sec: "60",
  obs_high_freq_until: "",
  obs_access_days: "7",
  obs_errors_days: "90",
  obs_visits_days: "30",
  obs_minute_days: "7",
  obs_hour_days: "90",
  obs_day_days: "365",
  obs_system_logs_days: "14",
  obs_login_audit_days: "180",
  obs_metrics_days: "30",
  obs_alerts_days: "90",
  // 自动在线备份与每日外链巡检
  auto_backup_enabled: "true",
  auto_link_check_enabled: "true",
  // —— 自更新配置（私有仓库 Release）——
  update_repo: "",
  update_channel: "stable",
  update_keep_releases: "3",
  // —— SEO 站长验证与白名单第三方统计 ——
  seo_google_verification: "",
  seo_baidu_verification: "",
  seo_bing_verification: "",
  analytics_ga_id: "",
  analytics_baidu_id: "",
  analytics_umami_url: "",
  analytics_umami_id: "",
};

// 设置项的展示元数据（后台设置页用）。select 类型需配 options。
export const SETTING_FIELDS: Array<{
  key: string;
  label: string;
  type?: "text" | "textarea" | "image" | "password" | "bool" | "select";
  hint?: string;
  options?: Array<{ value: string; label: string }>;
  group: string;
}> = [
  { key: "site_name", label: "站点名称", group: "品牌" },
  { key: "site_logo_text", label: "Logo 文字", hint: "显示在左上角方块的 1 个字", group: "品牌" },
  { key: "site_tagline", label: "站点副标题", group: "品牌" },
  {
    key: "site_url",
    label: "站点地址",
    hint: "如 https://codevault.cn。用于 sitemap、分享卡片徽图与邮件里的绝对下载链接；留空则自动用当前访问域名",
    group: "品牌",
  },
  {
    key: "cookie_secure",
    label: "会话 Cookie 强制 Secure",
    type: "select",
    options: [
      { value: "auto", label: "自动（推荐）" },
      { value: "true", label: "强制开启" },
      { value: "false", label: "强制关闭" },
    ],
    hint: "自动 = HTTPS 才加 Secure。若反向代理未透传 X-Forwarded-Proto 导致「登录成功但仍显示未登录」，可手动强制",
    group: "品牌",
  },

  { key: "hero_badge", label: "Hero 徽标文字", group: "首页" },
  { key: "hero_title", label: "Hero 主标题", group: "首页" },
  { key: "hero_subtitle", label: "Hero 副标题", type: "textarea", group: "首页" },
  {
    key: "hero_stats",
    label: "Hero 数据统计",
    hint: "格式：数值|说明，多项用英文逗号分隔。留空则不显示",
    group: "首页",
  },
  { key: "custom_title", label: "定制区标题", group: "首页" },
  { key: "custom_desc", label: "定制区说明", type: "textarea", group: "首页" },

  {
    key: "announcement_enabled",
    label: "启用顶部公告栏",
    type: "bool",
    hint: "开启后会在前台顶部展示一条可关闭的通知横幅",
    group: "公告栏",
  },
  {
    key: "announcement_text",
    label: "公告内容",
    hint: "如「🎉 毕业季上新：SpringBoot + Vue3 全栈项目持续更新中」",
    group: "公告栏",
  },
  {
    key: "announcement_link",
    label: "公告跳转链接（选填）",
    hint: "可填站内路径（如 /redeem）或 https:// 外链，留空则仅纯文字展示",
    group: "公告栏",
  },
  {
    key: "maintenance_enabled",
    label: "开启前台维护模式",
    type: "bool",
    hint: "开启后前台访客将看到维护公告页，管理后台（/admin）不受影响仍可正常登录操作",
    group: "公告栏",
  },
  {
    key: "maintenance_message",
    label: "维护公告文案",
    type: "textarea",
    hint: "维护模式开启时向前台访客展示的提示内容",
    group: "公告栏",
  },

  { key: "footer_desc", label: "页脚品牌说明", type: "textarea", group: "页脚" },
  { key: "footer_copyright", label: "版权后缀", hint: "如「仅供学习交流」", group: "页脚" },
  { key: "icp_number", label: "ICP 备案号", hint: "留空则不显示", group: "页脚" },
  { key: "icp_link", label: "ICP 备案链接", group: "页脚" },
  { key: "bilibili_url", label: "B 站主页地址", hint: "留空则隐藏", group: "页脚" },
  { key: "wechat_qr", label: "微信二维码", type: "image", group: "页脚" },
  { key: "group_qr", label: "粉丝群二维码", type: "image", group: "页脚" },
  { key: "contact_text", label: "二维码浮层提示文字", group: "页脚" },
  {
    key: "floating_contact_enabled",
    label: "启用右下角悬浮客服按钮",
    type: "bool",
    hint: "开启后前台页面右下角展示快捷咨询/购码悬浮球，方便访客随时扫码联系",
    group: "页脚",
  },

  // —— 邮件发送（SMTP）——
  {
    key: "smtp_host",
    label: "SMTP 服务器",
    hint: "如 smtp.qq.com、smtp.163.com",
    group: "邮件发送（SMTP）",
  },
  {
    key: "smtp_port",
    label: "SMTP 端口",
    hint: "常用：465（SSL）/ 587（STARTTLS）/ 25（明文）",
    group: "邮件发送（SMTP）",
  },
  {
    key: "smtp_secure",
    label: "启用 SSL/TLS",
    type: "bool",
    hint: "465 端口开启；587 端口关闭（自动 STARTTLS）",
    group: "邮件发送（SMTP）",
  },
  {
    key: "smtp_user",
    label: "发件邮箱账号",
    hint: "如 you@qq.com",
    group: "邮件发送（SMTP）",
  },
  {
    key: "smtp_pass",
    label: "邮箱授权码 / 密码",
    type: "password",
    hint: "QQ / 163 等邮箱用的是「授权码」，不是登录密码",
    group: "邮件发送（SMTP）",
  },
  {
    key: "smtp_from",
    label: "发件人显示地址",
    hint: "留空则使用上面的发件邮箱账号。部分邮箱要求必须与账号一致",
    group: "邮件发送（SMTP）",
  },
  {
    key: "smtp_ignore_ssl",
    label: "忽略 SSL 证书校验",
    type: "bool",
    hint: "⚠️ 仅用于自建 / 内网邮件服务器证书不匹配的情况，会降低安全性；生产环境建议关闭",
    group: "邮件发送（SMTP）",
  },

  {
    key: "notify_email",
    label: "新兑换通知邮箱",
    hint: "用户兑换成功时发送通知到此邮箱；留空则不通知",
    group: "通知与交付",
  },
  {
    key: "download_expire_days",
    label: "下载链接默认有效期（天）",
    hint: "新兑换生成的交付凭证有效期，0 = 永不过期",
    group: "通知与交付",
  },
  {
    key: "download_max_downloads",
    label: "下载链接默认次数上限",
    hint: "单条凭证每个文件/渠道最多下载次数，0 = 不限制",
    group: "通知与交付",
  },
  {
    key: "default_purchase_url",
    label: "默认发卡 / 购买地址（选填）",
    hint: "如面包多/爱发电/发卡网主页地址。项目详情页未单独填写购买链接时将展示此入口",
    group: "通知与交付",
  },
  {
    key: "issue_api_enabled",
    label: "启用发卡自动领码 API",
    type: "bool",
    hint: "开启后允许第三方发卡平台调用 POST /api/integration/issue-code 自动原子领码（支持按订单号幂等）",
    group: "通知与交付",
  },
  {
    key: "issue_api_secret",
    label: "发卡 API 密钥（Bearer / X-Api-Key）",
    type: "password",
    hint: "请设置 24 位以上随机强密钥，调用时放在 Authorization: Bearer <密钥> 或 X-Api-Key 请求头中",
    group: "通知与交付",
  },

  // —— 可观测性与告警（Bark）——
  {
    key: "bark_enabled",
    label: "启用 Bark 告警推送",
    type: "bool",
    hint: "开启后，触发或恢复告警时会通过服务端 HTTPS POST 发送至 Bark",
    group: "监控与告警",
  },
  {
    key: "bark_url",
    label: "Bark 服务地址",
    hint: "仅允许 HTTPS，默认 https://api.day.app（自建请填域名，不含 device_key）",
    group: "监控与告警",
  },
  {
    key: "bark_device_key",
    label: "Bark Device Key",
    type: "password",
    hint: "仅服务端加密/安全保存，绝不写入日志或前端 URL",
    group: "监控与告警",
  },
  {
    key: "admin_safe_path",
    label: "后台安全入口口令（防扫描隐身）",
    hint: "留空则不拦截；填入 4~48 位字母/数字/横线（如 vault-8x9k）后，直接访问 /admin 会返回 404，需通过 /admin-gate/你的口令 进入后台。若忘记口令可在环境变量设 ADMIN_SAFE_PATH_DISABLE=true 应急关闭",
    group: "安全防护",
  },
  {
    key: "captcha_enabled",
    label: "启用登录 / 注册 / 找回密码图形验证码",
    type: "bool",
    hint: "开启后，用户注册、登录、找回密码及管理员登录均需通过内置 SVG 图形验证码（零外部依赖，防撞库与恶意刷注册）",
    group: "安全防护",
  },
  {
    key: "trusted_proxies",
    label: "可信反向代理网段/IP",
    hint: "英文逗号分隔（如 127.0.0.1,10.0.0.0/8,172.16.0.0/12）。配置后仅信任列表内的代理透传头",
    group: "监控与告警",
  },
  {
    key: "obs_sampling_interval_sec",
    label: "运行监控采集间隔",
    type: "select",
    options: [
      { value: "15", label: "每 15 秒（高精细）" },
      { value: "30", label: "每 30 秒" },
      { value: "60", label: "每 1 分钟（默认）" },
      { value: "300", label: "每 5 分钟（省空间）" },
      { value: "600", label: "每 10 分钟（超省空间）" },
    ],
    hint: "控制后台采集 Node/容器/SQLite 运行指标的频率，保存后立即热生效，无需重启",
    group: "监控与告警",
  },
  {
    key: "obs_metrics_days",
    label: "监控图表指标保留天数",
    hint: "默认 30 天（支持 3～365 天）。长期保留建议将采集间隔调大至 5 分钟以减少数据库占用",
    group: "监控与告警",
  },
  { key: "obs_access_days", label: "普通 HTTP 请求保留天数", hint: "默认 7 天，可设 1～365 天", group: "监控与告警" },
  { key: "obs_errors_days", label: "异常及慢请求保留天数", hint: "默认 90 天，可设 1～365 天", group: "监控与告警" },
  { key: "obs_visits_days", label: "访客轨迹保留天数", hint: "默认 30 天，可设 1～365 天", group: "监控与告警" },
  { key: "obs_minute_days", label: "分钟访问汇总保留天数", hint: "默认 7 天，可设 1～365 天", group: "监控与告警" },
  { key: "obs_hour_days", label: "小时访问汇总保留天数", hint: "默认 90 天，可设 1～365 天", group: "监控与告警" },
  { key: "obs_day_days", label: "每日访问汇总保留天数", hint: "默认 365 天，可设 1～365 天", group: "监控与告警" },
  {
    key: "obs_system_logs_days",
    label: "系统日志保留天数",
    hint: "默认 14 天，后台定时任务分批清理",
    group: "监控与告警",
  },
  {
    key: "obs_login_audit_days",
    label: "登录审计保留天数",
    hint: "默认 180 天，满足安全合规追溯",
    group: "监控与告警",
  },
  {
    key: "auto_backup_enabled",
    label: "启用每日自动在线备份",
    type: "bool",
    hint: "开启后后台调度器每天自动执行一次 SQLite 在线备份，并按 BACKUP_KEEP（默认 30 份）自动轮转清理旧备份",
    group: "监控与告警",
  },
  {
    key: "auto_link_check_enabled",
    label: "启用每日外链死链巡检",
    type: "bool",
    hint: "开启后后台每天自动探测所有已发布项目的网盘外链与在线演示地址，发现失效立即推送 Bark 告警",
    group: "监控与告警",
  },
  {
    key: "update_repo",
    label: "更新源仓库 (owner/repo)",
    hint: "如 602star/javacode；也可在「系统更新」页面配置仓库与加密存储的 Release 只读 Token",
    group: "系统更新",
  },
  {
    key: "update_channel",
    label: "更新渠道",
    type: "select",
    options: [
      { value: "stable", label: "稳定版 (stable)" },
      { value: "beta", label: "测试版 (beta)" },
    ],
    group: "系统更新",
  },
  {
    key: "update_keep_releases",
    label: "本地保留历史版本数",
    hint: "默认保留最近 3 个已验证版本供快速回滚",
    group: "系统更新",
  },
  {
    key: "seo_google_verification",
    label: "Google 站长验证（google-site-verification）",
    hint: "仅填 content 值即可，例如 abc123XYZ，留空不输出 meta 标签",
    group: "统计与站长验证",
  },
  {
    key: "seo_baidu_verification",
    label: "百度搜索资源平台验证（baidu-site-verification）",
    hint: "仅填 content 值即可，例如 codeva-xxxx",
    group: "统计与站长验证",
  },
  {
    key: "seo_bing_verification",
    label: "Bing 站长验证（msvalidate.01）",
    hint: "仅填 content 值即可，留空不输出",
    group: "统计与站长验证",
  },
  {
    key: "analytics_ga_id",
    label: "Google Analytics 4 衡量 ID",
    hint: "格式如 G-XXXXXXXXXX（仅对前台页面生效，后台 /admin 不上报）",
    group: "统计与站长验证",
  },
  {
    key: "analytics_baidu_id",
    label: "百度统计站点 ID",
    hint: "仅填 hm.js? 后面的 32 位十六进制字符串，无需粘贴整段 script 代码",
    group: "统计与站长验证",
  },
  {
    key: "analytics_umami_url",
    label: "Umami 脚本地址（https://）",
    hint: "如 https://cloud.umami.is/script.js 或自建 Umami 地址，需配合下方 Website ID 使用",
    group: "统计与站长验证",
  },
  {
    key: "analytics_umami_id",
    label: "Umami Website ID",
    hint: "UUID 格式，与上方 Umami 脚本地址同时填写后生效",
    group: "统计与站长验证",
  },
];
