export type CodeRow = {
  id: number;
  code: string;
  project_id: string;
  code_type?: string;
  bundle_project_ids?: string | null;
  status: string;
  note?: string | null;
  expires_at?: string | null;
  issued_order_no?: string | null;
  redeemed_at: string | null;
  redeemed_ip: string | null;
  created_at: string;
  project_title: string | null;
};

export type Summary = {
  total: number;
  unused: number;
  used: number;
  disabled: number;
};

export type BundleOption = {
  id: number;
  title: string;
  projectIds: string[];
};

export const STATUS_META: Record<string, { label: string; cls: string }> = {
  unused: { label: "未使用", cls: "bg-success/10 text-success" },
  used: { label: "已使用", cls: "bg-line text-muted" },
  disabled: { label: "已禁用", cls: "bg-red-100 text-red-600" },
};

export function isExpired(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt.replace(" ", "T"));
  return Number.isFinite(ms) && ms <= Date.now();
}
