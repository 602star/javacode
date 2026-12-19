import type Database from "better-sqlite3";
import { getDb } from "./db";
import {
  EMAIL_THEME_META,
  normalizeEmailTheme,
  type EmailTheme,
  type TemplateCategory,
} from "./email-themes";

export { EMAIL_THEME_META, normalizeEmailTheme, type EmailTheme, type TemplateCategory };

export type BuiltinTemplateDef = {
  code: string;
  name: string;
  category: TemplateCategory;
  theme: EmailTheme;
  isSystem: boolean;
  variables: string[];
  subject: string;
  body: string;
};

export const BUILTIN_TEMPLATES: BuiltinTemplateDef[] = [
  // —— 1. 系统事务模板（不可删除，可编辑与恢复默认）——
  {
    code: "sys_forgot_password",
    name: "找回 / 重置密码",
    category: "system",
    theme: "minimal",
    isSystem: true,
    variables: ["{{siteName}}", "{{resetUrl}}", "{{expireMinutes}}", "{{email}}"],
    subject: "【{{siteName}}】重置密码链接",
    body: [
      "你好：",
      "",
      "我们收到了你的密码重置请求，请点击下方按钮设置新密码（**{{expireMinutes}} 分钟内有效**，仅可使用一次）：",
      "",
      "[立即重置密码]({{resetUrl}})",
      "",
      "如果按钮无法点击，请复制以下链接到浏览器打开：",
      "{{resetUrl}}",
      "",
      "如非本人操作，请直接忽略本邮件，你的账号密码不会被更改。",
    ].join("\n"),
  },
  {
    code: "sys_redeem_delivery",
    name: "单项目兑换交付通知",
    category: "system",
    theme: "brand",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{code}}", "{{deliverySummary}}", "{{redeemUrl}}"],
    subject: "【{{siteName}}】你兑换的项目「{{projectTitle}}」已交付",
    body: [
      "你好：",
      "",
      "你已成功兑换项目 **「{{projectTitle}}」**（兑换码：{{code}}）。",
      "",
      "{{deliverySummary}}",
      "",
      "[前往我的兑换查看资源]({{redeemUrl}})",
      "",
      "如遇链接失效或部署运行问题，可在「我的兑换」中随时提交售后反馈。",
    ].join("\n"),
  },
  {
    code: "sys_bundle_delivery",
    name: "套餐合集兑换交付通知",
    category: "system",
    theme: "brand",
    isSystem: true,
    variables: ["{{siteName}}", "{{bundleTitle}}", "{{projectCount}}", "{{code}}", "{{deliverySummary}}", "{{redeemUrl}}"],
    subject: "【{{siteName}}】套餐「{{bundleTitle}}」已全部交付（共 {{projectCount}} 个项目）",
    body: [
      "你好：",
      "",
      "你已成功兑换套餐 **「{{bundleTitle}}」**（兑换码：{{code}}，包含 {{projectCount}} 个项目）：",
      "",
      "{{deliverySummary}}",
      "",
      "[前往我的兑换下载全部项目]({{redeemUrl}})",
      "",
      "感谢你的支持，祝开发顺利！",
    ].join("\n"),
  },
  {
    code: "sys_issue_reply",
    name: "售后工单官方回复",
    category: "system",
    theme: "minimal",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{statusLabel}}", "{{adminNote}}", "{{redeemUrl}}"],
    subject: "【{{siteName}}】你提交的「{{projectTitle}}」反馈已有最新回复",
    body: [
      "你好：",
      "",
      "你关于项目 **「{{projectTitle}}」** 的售后反馈状态已更新为：**{{statusLabel}}**。",
      "",
      "管理员回复：",
      "{{adminNote}}",
      "",
      "[前往我的兑换查看详情]({{redeemUrl}})",
    ].join("\n"),
  },
  {
    code: "sys_renewal_approved",
    name: "续期 / 重置次数申请通过",
    category: "system",
    theme: "minimal",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{detail}}", "{{adminNote}}", "{{redeemUrl}}"],
    subject: "【{{siteName}}】「{{projectTitle}}」下载续期申请已通过",
    body: [
      "你好：",
      "",
      "你提交的项目 **「{{projectTitle}}」** 续期/重置下载次数申请已审批通过！",
      "",
      "- 处理结果：{{detail}}",
      "{{adminNote}}",
      "",
      "[立即前往下载]({{redeemUrl}})",
    ].join("\n"),
  },
  {
    code: "sys_renewal_rejected",
    name: "续期 / 重置次数申请未通过",
    category: "system",
    theme: "minimal",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{adminNote}}", "{{redeemUrl}}"],
    subject: "【{{siteName}}】「{{projectTitle}}」下载续期申请处理结果",
    body: [
      "你好：",
      "",
      "很抱歉，你提交的项目 **「{{projectTitle}}」** 续期申请暂未通过。",
      "",
      "说明：{{adminNote}}",
      "",
      "如有疑问，请前往「我的兑换」重新提交补充说明或联系客服。",
    ].join("\n"),
  },
  {
    code: "sys_changelog_notify",
    name: "项目版本更新自动通知",
    category: "system",
    theme: "dark",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{version}}", "{{changelog}}", "{{redeemUrl}}"],
    subject: "【{{siteName}}】「{{projectTitle}}」发布新版本 {{version}}",
    body: [
      "你好：",
      "",
      "你已兑换的项目 **「{{projectTitle}}」** 现已发布 **{{version}}** 更新：",
      "",
      "{{changelog}}",
      "",
      "[前往我的兑换获取最新版]({{redeemUrl}})",
    ].join("\n"),
  },

  // —— 2. 告警与运维推送模板（Bark + 告警邮件统一复用）——
  {
    code: "push_alert_firing",
    name: "监控告警触发推送",
    category: "alert",
    theme: "alert",
    isSystem: true,
    variables: ["{{siteName}}", "{{severity}}", "{{ruleName}}", "{{summary}}", "{{metricValue}}", "{{threshold}}", "{{time}}"],
    subject: "【{{severity}}】{{ruleName}}",
    body: [
      "{{summary}}",
      "",
      "- 当前值：{{metricValue}}",
      "- 阈值：{{threshold}}",
      "- 触发时间：{{time}}",
    ].join("\n"),
  },
  {
    code: "push_alert_resolved",
    name: "监控告警恢复推送",
    category: "alert",
    theme: "minimal",
    isSystem: true,
    variables: ["{{siteName}}", "{{ruleName}}", "{{metricValue}}", "{{time}}"],
    subject: "【已恢复】{{ruleName}}",
    body: [
      "监控指标已恢复正常，当前值：{{metricValue}}。",
      "",
      "- 恢复时间：{{time}}",
    ].join("\n"),
  },
  {
    code: "push_link_broken",
    name: "外链死链巡检告警",
    category: "alert",
    theme: "alert",
    isSystem: true,
    variables: ["{{siteName}}", "{{brokenCount}}", "{{checkedCount}}", "{{brokenList}}"],
    subject: "【死链巡检】发现 {{brokenCount}} 条失效链接",
    body: [
      "本次共巡检 {{checkedCount}} 条链接，发现 **{{brokenCount}} 条异常**：",
      "",
      "{{brokenList}}",
      "",
      "请尽快登录管理后台更换有效网盘或演示地址。",
    ].join("\n"),
  },
  {
    code: "push_new_issue",
    name: "新售后工单提醒（管理员）",
    category: "alert",
    theme: "alert",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{issueType}}", "{{detail}}", "{{contact}}"],
    subject: "【新售后工单】{{projectTitle}}",
    body: [
      "- 问题类型：{{issueType}}",
      "- 联系方式：{{contact}}",
      "- 反馈说明：{{detail}}",
    ].join("\n"),
  },
  {
    code: "push_new_renewal",
    name: "新续期申请提醒（管理员）",
    category: "alert",
    theme: "minimal",
    isSystem: true,
    variables: ["{{siteName}}", "{{projectTitle}}", "{{reason}}", "{{email}}"],
    subject: "【新续期申请】{{projectTitle}}",
    body: [
      "- 申请用户：{{email}}",
      "- 申请原因：{{reason}}",
      "",
      "请前往管理后台「售后工单 / 续期」及时审批。",
    ].join("\n"),
  },

  // —— 3. 营销与运营模板（可自由编辑/删除，预置 5 套精选 + 原有 3 套）——
  {
    code: "mkt_welcome",
    name: "新用户注册欢迎与引导",
    category: "marketing",
    theme: "brand",
    isSystem: false,
    variables: ["{{siteName}}", "{{nickname}}", "{{siteUrl}}"],
    subject: "欢迎加入 {{siteName}}，开启高质量源码之旅！",
    body: [
      "你好 {{nickname}}：",
      "",
      "欢迎注册 **{{siteName}}**！这里精选了可直接落地的全栈实战与毕设源码，均配备详细文档与售后保障。",
      "",
      "- 浏览精选项目：支持按技术栈（SpringBoot / Vue / React）快速筛选",
      "- 兑换即刻交付：自动绑定账号，永久留存下载凭证",
      "- 专属售后支持：遇到部署问题可直接在「我的兑换」提交工单",
      "",
      "[立即逛逛精选项目]({{siteUrl}})",
    ].join("\n"),
  },
  {
    code: "mkt_first_order",
    name: "潜客首单限时优惠",
    category: "marketing",
    theme: "promo",
    isSystem: false,
    variables: ["{{siteName}}", "{{nickname}}", "{{siteUrl}}"],
    subject: "【{{siteName}}】专属首单立减福利，精选源码限时特惠！",
    body: [
      "你好 {{nickname}}：",
      "",
      "注意到你已经加入 **{{siteName}}** 一段时间啦！本周我们为未购新同学准备了 **精选源码首单特惠** 与 **多项目组合套餐立省活动**：",
      "",
      "- 热门全栈 / 毕设项目限时直降",
      "- 套餐合集打包兑换更划算",
      "- 含完整数据库脚本 + 运行说明文档",
      "",
      "[立即查看特惠项目]({{siteUrl}})",
    ].join("\n"),
  },
  {
    code: "mkt_new_release",
    name: "新品源码首发上线",
    category: "marketing",
    theme: "dark",
    isSystem: false,
    variables: ["{{siteName}}", "{{nickname}}", "{{projectTitle}}", "{{siteUrl}}"],
    subject: "【新品首发】{{siteName}} 重磅上线：{{projectTitle}}",
    body: [
      "你好 {{nickname}}：",
      "",
      "**{{siteName}}** 刚刚上线了全新实战项目 **「{{projectTitle}}」**：",
      "",
      "- 完整前后端分离架构，开箱即跑",
      "- 附带全套表结构、接口文档与部署手册",
      "- 首发期间享早鸟优惠价",
      "",
      "[抢先查看项目详情]({{siteUrl}})",
    ].join("\n"),
  },
  {
    code: "mkt_winback",
    name: "老客沉默唤醒 / 返场福利",
    category: "marketing",
    theme: "promo",
    isSystem: false,
    variables: ["{{siteName}}", "{{nickname}}", "{{siteUrl}}"],
    subject: "好久不见 {{nickname}}！{{siteName}} 近期上新与老客回馈",
    body: [
      "你好 {{nickname}}：",
      "",
      "好久不见！最近 **{{siteName}}** 又陆续更新了多套高星实战源码与全新套餐合集，老朋友回访即可享受专属返场优惠。",
      "",
      "[回来看看最新上线]({{siteUrl}})",
      "",
      "感谢你一直以来的信任与支持！",
    ].join("\n"),
  },
  {
    code: "mkt_maintenance",
    name: "系统维护 / 升级公告",
    category: "marketing",
    theme: "minimal",
    isSystem: false,
    variables: ["{{siteName}}", "{{nickname}}", "{{date}}", "{{siteUrl}}"],
    subject: "【{{siteName}}】系统升级维护公告（{{date}}）",
    body: [
      "你好 {{nickname}}：",
      "",
      "为提供更稳定的下载与访问体验，**{{siteName}}** 计划于近期进行系统升级维护：",
      "",
      "- 维护内容：服务器性能优化与资源加速节点升级",
      "- 影响范围：维护期间可能出现短时无法访问，已购凭证与数据不受任何影响",
      "",
      "[访问站点查看最新状态]({{siteUrl}})",
      "",
      "给你带来的不便敬请谅解！",
    ].join("\n"),
  },
];

const BUILTIN_BY_CODE = new Map(BUILTIN_TEMPLATES.map((t) => [t.code, t]));

/** 幂等补齐所有内置系统/告警/精选营销模板（不覆盖管理员已修改的内容） */
export function ensureBuiltinTemplates(db: Database.Database): void {
  const ins = db.prepare(`
    INSERT OR IGNORE INTO email_templates (
      code, name, category, theme, is_system, variables_hint, subject, body
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const t of BUILTIN_TEMPLATES) {
      ins.run(
        t.code,
        t.name,
        t.category,
        t.theme,
        t.isSystem ? 1 : 0,
        t.variables.join(","),
        t.subject,
        t.body
      );
    }
  });
  tx();
}

function substituteVars(tpl: string, vars: Record<string, string | number | null | undefined>): string {
  let out = tpl;
  for (const [k, v] of Object.entries(vars)) {
    const key = k.startsWith("{{") ? k : `{{${k}}}`;
    out = out.replaceAll(key, v === null || v === undefined ? "" : String(v));
  }
  return out;
}

/**
 * 渲染系统/告警模板：优先读取后台自定义内容，缺失或留空时自动安全回退到出厂默认模板，
 * 绝不因误编辑导致找回密码或告警推送失效。
 */
export function renderSystemTemplate(
  code: string,
  vars: Record<string, string | number | null | undefined>
): { subject: string; body: string; theme: EmailTheme } {
  const fallback = BUILTIN_BY_CODE.get(code);
  let row: { subject: string; body: string; theme: string } | undefined;
  try {
    row = getDb()
      .prepare("SELECT subject, body, theme FROM email_templates WHERE code = ?")
      .get(code) as { subject: string; body: string; theme: string } | undefined;
  } catch {
    // ignore
  }

  const rawSubject = row?.subject?.trim() || fallback?.subject || "";
  const rawBody = row?.body?.trim() || fallback?.body || "";
  const theme = normalizeEmailTheme(row?.theme, fallback?.theme ?? "brand");

  return {
    subject: substituteVars(rawSubject, vars),
    body: substituteVars(rawBody, vars),
    theme,
  };
}

/** 将指定内置模板恢复为出厂默认文案与皮肤 */
export function resetBuiltinTemplateById(id: number): { ok: true; name: string } | { ok: false; error: string } {
  const db = getDb();
  const row = db
    .prepare("SELECT id, code, name FROM email_templates WHERE id = ?")
    .get(id) as { id: number; code: string | null; name: string } | undefined;
  if (!row) return { ok: false, error: "模板不存在" };
  if (!row.code) return { ok: false, error: "仅内置模板支持恢复默认" };
  const def = BUILTIN_BY_CODE.get(row.code);
  if (!def) return { ok: false, error: "未找到该模板的出厂默认配置" };

  db.prepare(
    `UPDATE email_templates
        SET name = ?, subject = ?, body = ?, theme = ?, variables_hint = ?,
            updated_at = datetime('now','localtime')
      WHERE id = ?`
  ).run(def.name, def.subject, def.body, def.theme, def.variables.join(","), id);
  return { ok: true, name: def.name };
}
