/**
 * 限时特价辅助计算（客户端安全）。
 *
 * 规则：
 * - 项目 `price` 始终代表常规售价（划线原价）。
 * - 当 `promoPrice` 非空，且未设置 `promoEndsAt` 或当前时间早于 `promoEndsAt` 时，
 *   视为特价生效中；到期后自动恢复为常规 `price`，无需定时脚本修改数据库。
 */

export type PriceDisplay = {
  /** 当前展示的成交价（特价生效时为 promoPrice，否则为 price） */
  currentPrice?: string;
  /** 划线原价（仅当特价生效且常规 price 存在且与特价不同时返回） */
  originalPrice?: string;
  /** 是否处于特价生效中 */
  isPromoActive: boolean;
  /** 特价截止时间（原样 YYYY-MM-DD HH:mm:ss 或 ISO 字符串） */
  promoEndsAt?: string;
  /** 简短截止文案，例如 "截至 12/31 23:59" */
  promoBadgeText?: string;
};

export function parsePromoDate(raw?: string | null): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  // 兼容 "YYYY-MM-DD HH:mm:ss" 与 ISO 格式
  const normalized = s.includes("T") ? s : s.replace(" ", "T");
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function resolveProjectPrice(
  project: {
    price?: string | null;
    promoPrice?: string | null;
    promoEndsAt?: string | null;
  },
  now: Date = new Date()
): PriceDisplay {
  const basePrice = project.price?.trim() || undefined;
  const promoPrice = project.promoPrice?.trim() || undefined;
  const promoEndsAt = project.promoEndsAt?.trim() || undefined;

  if (!promoPrice) {
    return {
      currentPrice: basePrice,
      isPromoActive: false,
    };
  }

  const endDate = parsePromoDate(promoEndsAt);
  if (endDate && endDate.getTime() <= now.getTime()) {
    return {
      currentPrice: basePrice,
      isPromoActive: false,
    };
  }

  let promoBadgeText = "限时特价";
  if (endDate) {
    const mm = String(endDate.getMonth() + 1).padStart(2, "0");
    const dd = String(endDate.getDate()).padStart(2, "0");
    const hh = String(endDate.getHours()).padStart(2, "0");
    const min = String(endDate.getMinutes()).padStart(2, "0");
    promoBadgeText = `限时特价 · 截至 ${mm}/${dd} ${hh}:${min}`;
  }

  return {
    currentPrice: promoPrice,
    originalPrice: basePrice && basePrice !== promoPrice ? basePrice : undefined,
    isPromoActive: true,
    promoEndsAt,
    promoBadgeText,
  };
}
