// 站点设置默认值（纯常量模块：无任何 Node/DB 依赖，可被客户端组件安全引用）

export const SETTING_DEFAULTS: Record<string, string> = {
  // 品牌
  site_name: "青戈技术小栈",
  site_logo_text: "青",
  site_tagline: "优质原创计算机实战项目资源平台",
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
    hint: "如 https://codenice.cn。用于 sitemap、分享卡片徽图与邮件里的绝对下载链接；留空则自动用当前访问域名",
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

  { key: "footer_desc", label: "页脚品牌说明", type: "textarea", group: "页脚" },
  { key: "footer_copyright", label: "版权后缀", hint: "如「仅供学习交流」", group: "页脚" },
  { key: "icp_number", label: "ICP 备案号", hint: "留空则不显示", group: "页脚" },
  { key: "icp_link", label: "ICP 备案链接", group: "页脚" },
  { key: "bilibili_url", label: "B 站主页地址", hint: "留空则隐藏", group: "页脚" },
  { key: "wechat_qr", label: "微信二维码", type: "image", group: "页脚" },
  { key: "group_qr", label: "粉丝群二维码", type: "image", group: "页脚" },
  { key: "contact_text", label: "二维码浮层提示文字", group: "页脚" },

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
    hint: "单条凭证最多下载次数，0 = 不限制",
    group: "通知与交付",
  },
];
