/**
 * 纯展示用的格式化工具。
 *
 * 刻意不引入任何 Node 内置模块，这样客户端组件也能安全引用；
 * 服务端（system-info.ts）与前端共用同一套口径，避免两边显示不一致。
 */

/** 字节 → 「1.2 MB」 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** 秒 → 「3 天 4 小时 12 分」 */
export function formatDuration(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d} 天`);
  if (h) parts.push(`${h} 小时`);
  if (m) parts.push(`${m} 分`);
  if (!parts.length) parts.push(`${Math.round(sec)} 秒`);
  return parts.join(" ");
}

/** 千分位 */
export function formatNumber(n: number): string {
  return n.toLocaleString("zh-CN");
}

/** 内存占用百分比 → 颜色（绿 / 黄 / 红） */
export function usageColor(pct: number): {
  bar: string;
  text: string;
  label: string;
} {
  if (pct >= 90)
    return { bar: "bg-red-500", text: "text-red-600", label: "偏高" };
  if (pct >= 75)
    return { bar: "bg-amber-500", text: "text-amber-600", label: "注意" };
  return { bar: "bg-success", text: "text-success", label: "正常" };
}