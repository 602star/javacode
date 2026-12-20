import { SETTING_FIELDS } from "@/lib/site-defaults";

const sections = [
  { id: "brand", label: "基础", title: "站点品牌", group: "品牌" },
  { id: "home", label: "首页", title: "首页文案", group: "首页" },
  { id: "notice", label: "公告", title: "公告与维护模式", group: "公告栏" },
  { id: "footer", label: "页脚联系", title: "页脚与联系方式", group: "页脚" },
  { id: "mail", label: "邮件", title: "邮件发送（SMTP）", group: "邮件发送（SMTP）" },
  { id: "delivery", label: "交付", title: "兑换通知与交付", group: "通知与交付" },
  { id: "security", label: "安全", title: "安全防护", group: "安全防护" },
  { id: "analytics", label: "站长统计", title: "统计与站长验证", group: "统计与站长验证" },
  { id: "monitor", label: "监控告警", title: "监控采集与 Bark 告警", group: "监控与告警" },
  { id: "retention", label: "数据保留", title: "监控与日志保留期限", group: "数据保留" },
  { id: "system", label: "系统维护", title: "自动任务与系统更新", group: "系统更新" },
];

type Field = (typeof SETTING_FIELDS)[number];

function sectionFor(field: Field) {
  if (field.key === "cookie_secure" || field.key === "trusted_proxies") return "security";
  if (field.key.startsWith("obs_") && field.key.endsWith("_days")) return "retention";
  if (field.key === "auto_backup_enabled" || field.key === "auto_link_check_enabled") return "system";
  return sections.find((s) => s.group === field.group)?.id ?? "system";
}

export const settingsSections = sections.map((section) => ({
  ...section,
  fields: SETTING_FIELDS.filter((field) => sectionFor(field) === section.id),
}));

export function visibleSettings(active: string, query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return settingsSections.filter((section) => section.id === active);
  return settingsSections.map((section) => ({
    ...section,
    fields: section.fields.filter((field) =>
      [section.label, section.title, field.label, field.key, field.hint]
        .some((text) => text?.toLowerCase().includes(term))
    ),
  })).filter((section) => section.fields.length);
}
