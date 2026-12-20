import { isEmptyDetail } from "@/lib/detail";
import { isVideoUrl, parseVideoSource } from "@/lib/video";
import { resolveProjectPrice } from "@/lib/promo";
import type { ProjectRow } from "./types";

export const missingLabels = ["缺封面", "缺截图", "缺视频", "缺详情"] as const;

export function missingContent(p: Pick<ProjectRow, "cover" | "gallery" | "video_id" | "detail">) {
  const missing: string[] = [];
  if (!p.cover?.trim() || isVideoUrl(p.cover)) missing.push("缺封面");
  if (!p.gallery.some((url) => url.trim() && !isVideoUrl(url))) missing.push("缺截图");
  if (!parseVideoSource(p.video_id ?? undefined) && !p.gallery.some(isVideoUrl)) missing.push("缺视频");
  if (isEmptyDetail(p.detail)) missing.push("缺详情");
  return missing;
}

export const codeKey = (s?: string | null) => s?.trim().toLowerCase() || "";

export function duplicateCodes(rows: Pick<ProjectRow, "internal_code">[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const row of rows) {
    const key = codeKey(row.internal_code);
    if (!key) continue;
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}

export function projectPrice(p: Pick<ProjectRow, "price" | "promo_price" | "promo_ends_at">) {
  return resolveProjectPrice({ price: p.price, promoPrice: p.promo_price, promoEndsAt: p.promo_ends_at });
}

export function sortProjects(rows: ProjectRow[], order: string) {
  if (!order) return rows;
  const [key, direction] = order.split("-");
  const value = (p: ProjectRow) => {
    if (key === "views") return p.views;
    if (key === "stock") return p.unused_codes_count ?? 0;
    if (key === "updated") return p.updated_at;
    const price = projectPrice(p).currentPrice?.replace(/[,，]/g, "");
    if (price === "免费") return 0;
    const number = price?.match(/\d+(?:\.\d+)?/);
    return number ? Number(number[0]) : null;
  };
  return rows.map((row) => ({ row, v: value(row) })).sort((a, b) => {
    if (a.v === b.v) return 0;
    if (a.v === null || b.v === null) return a.v === null ? 1 : -1;
    return (a.v > b.v ? 1 : -1) * (direction === "asc" ? 1 : -1);
  }).map(({ row }) => row);
}
