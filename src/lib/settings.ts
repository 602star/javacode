import { cache } from "react";
import { getDb } from "./db";
import { SETTING_DEFAULTS } from "./site-defaults";

export type Settings = Record<string, string>;

// 读取全部站点设置（缺失项回退默认值）。
//
// 用 React cache() 做「单次请求内去重」：同一渲染里 layout ×2、Header、
// Footer、页面各自调用，此前会重复全表扫 site_settings 5~6 次。
// 零改动调用方签名，跨请求不缓存（后台改设置立即生效）。
export const getSettings = cache((): Settings => {
  const out: Settings = { ...SETTING_DEFAULTS };
  try {
    const rows = getDb()
      .prepare("SELECT key, value FROM site_settings")
      .all() as Array<{ key: string; value: string | null }>;
    for (const r of rows) {
      if (r.key in out) out[r.key] = r.value ?? "";
    }
  } catch {
    // 数据库尚未初始化时回退到默认值
  }
  return out;
});

export function getSetting(key: string): string {
  return getSettings()[key] ?? SETTING_DEFAULTS[key] ?? "";
}

export function getNumberSetting(key: string, fallback = 0): number {
  const n = Number(getSetting(key));
  return Number.isFinite(n) ? n : fallback;
}

// 更新设置：只接受 site-defaults 中已知的键，避免脏键写入
export function updateSettings(patch: Record<string, unknown>): number {
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO site_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  let n = 0;
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (!(k in SETTING_DEFAULTS)) continue;
      stmt.run(k, String(v ?? ""));
      n += 1;
    }
  });
  tx();
  return n;
}

// Hero 数据统计：解析 "100+|实战项目,38w+|视频播放"
export function parseHeroStats(raw: string): Array<{ n: string; label: string }> {
  return String(raw || "")
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [n, ...rest] = item.split("|");
      return { n: (n ?? "").trim(), label: rest.join("|").trim() };
    })
    .filter((s) => s.n && s.label);
}
