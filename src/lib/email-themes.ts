export type EmailTheme = "brand" | "minimal" | "dark" | "promo" | "alert";
export type TemplateCategory = "system" | "marketing" | "alert";

export const EMAIL_THEME_META: Array<{
  key: EmailTheme;
  label: string;
  desc: string;
  swatch: string;
}> = [
  { key: "brand", label: "暖橙品牌", desc: "暖橙渐变顶栏，适合日常与交付", swatch: "#e05c2a" },
  { key: "minimal", label: "极简商务", desc: "清爽白底细条，适合改密与工单", swatch: "#1f2937" },
  { key: "dark", label: "暗夜科技", desc: "深色极客卡片，适合源码更新", swatch: "#1e1b4b" },
  { key: "promo", label: "节日促销", desc: "红金大横幅，适合特惠活动", swatch: "#dc2626" },
  { key: "alert", label: "告警警戒", desc: "绯红警示顶栏，适合监控预警", swatch: "#b91c1c" },
];

export function normalizeEmailTheme(
  raw: unknown,
  fallback: EmailTheme = "brand"
): EmailTheme {
  const s = String(raw ?? "").trim();
  if (s === "brand" || s === "minimal" || s === "dark" || s === "promo" || s === "alert") {
    return s;
  }
  return fallback;
}
