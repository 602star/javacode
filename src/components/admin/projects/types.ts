import type { DeliveryFileItem, DeliveryLinkItem } from "@/lib/delivery";
import { emptyDetail, type ProjectDetail } from "@/lib/detail";

export const MAX_GALLERY_COUNT = 20;

export const INPUT_CLS =
  "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

export type ProjectRow = {
  id: string;
  title: string;
  source_name: string | null;
  source_dir: string | null;
  repo_url: string | null;
  cost_cents: number | null;
  internal_code: string | null;
  admin_note: string | null;
  summary: string;
  cover: string | null;
  tags: string[];
  category: string;
  views: number;
  price: string | null;
  promo_price?: string | null;
  promo_ends_at?: string | null;
  sort_order?: number;
  video_id: string | null;
  status: string;
  listing_state: "published" | "offline" | "draft" | "scheduled";
  publish_at: string | null;
  schedule_seconds: number | null;
  listed_at: string | null;
  last_unlisted_at: string | null;
  latest_version: string | null;
  version_at: string | null;
  version_days: number | null;
  version_gap: number | null;
  updated_at: string;
  delivery_url: string | null;
  delivery_code: string | null;
  delivery_note: string | null;
  delivery_file: string | null;
  delivery_files?: DeliveryFileItem[];
  delivery_links?: DeliveryLinkItem[];
  delivery_expire_days: number | null;
  delivery_max_downloads: number | null;
  demo_url: string | null;
  purchase_url?: string | null;
  gallery: string[];
  detail: ProjectDetail;
  unused_codes_count?: number;
  active_grants_count?: number;
  deleted_at?: string | null;
};

export type CategoryOption = { slug: string; label: string };
export type TagOption = { id: number; name: string };

export type ChangelogItem = {
  id: number;
  version: string;
  content: string;
  notified_count: number;
  created_at: string;
};

export const EMPTY_FORM = {
  title: "",
  sourceName: "", sourceDir: "", repoUrl: "", cost: "",
  internalCode: "",
  adminNote: "",
  summary: "",
  category: "featured",
  price: "",
  promoPrice: "",
  promoEndsAt: "",
  sortOrder: 0,
  tagsText: "",
  videoId: "",
  demoUrl: "",
  purchaseUrl: "",
  status: "draft",
  cover: "",
  gallery: [] as string[],
  deliveryNote: "",
  deliveryFiles: [] as DeliveryFileItem[],
  deliveryLinks: [] as DeliveryLinkItem[],
  deliveryExpireDays: 0,
  deliveryMaxDownloads: 0,
  detail: emptyDetail(),
};

export type ProjectFormState = typeof EMPTY_FORM;
