import { NextResponse } from "next/server";
import { OBS_CONFIG } from "./config";

/**
 * 统一可观测性 API 响应信封（设计基线 10.1）。
 * 显式携带 generatedAt、dataAsOf、source、stale 与 samplingIntervalSeconds，
 * 前端据此展示“正常 / 数据过期(stale) / 未采集”状态，绝不把缺失数据伪装成绿色 0。
 */

export type OpsMeta = {
  generatedAt: string;
  dataAsOf: string | null;
  source: string;
  stale: boolean;
  samplingIntervalSeconds: number;
  warnings?: string[];
};

export function opsJson<T>(
  data: T,
  meta: Omit<OpsMeta, "generatedAt" | "samplingIntervalSeconds"> & {
    samplingIntervalSeconds?: number;
  },
  status = 200
) {
  return NextResponse.json(
    {
      data,
      meta: {
        generatedAt: new Date().toISOString(),
        samplingIntervalSeconds: meta.samplingIntervalSeconds ?? OBS_CONFIG.samplingIntervalSec,
        dataAsOf: meta.dataAsOf,
        source: meta.source,
        stale: meta.stale,
        ...(meta.warnings && meta.warnings.length > 0 ? { warnings: meta.warnings } : {}),
      },
      error: null,
    },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

export function parseRangeMs(raw: string | null, fallback = "24h"): {
  range: string;
  ms: number;
  sinceIso: string;
} {
  const map: Record<string, number> = {
    "15m": 15 * 60 * 1000,
    "1h": 60 * 60 * 1000,
    "6h": 6 * 3600 * 1000,
    "24h": 24 * 3600 * 1000,
    "7d": 7 * 86400 * 1000,
    "30d": 30 * 86400 * 1000,
    "90d": 90 * 86400 * 1000,
    "180d": 180 * 86400 * 1000,
    "365d": 365 * 86400 * 1000,
  };
  const key = raw && Object.hasOwn(map, raw) ? raw : fallback;
  const ms = map[key];
  return {
    range: key,
    ms,
    sinceIso: new Date(Date.now() - ms).toISOString(),
  };
}

/** 支持预设区间（15m~365d）或自定义 from/to 时间区间 */
export function parseTimeWindow(
  params: URLSearchParams,
  fallback = "24h"
): {
  range: string;
  ms: number;
  sinceIso: string;
  untilIso: string;
  isCustom: boolean;
} {
  const rawFrom = params.get("from");
  const rawTo = params.get("to");
  if (rawFrom) {
    const fromMs = Date.parse(rawFrom);
    const toMs = rawTo ? Date.parse(rawTo) : Date.now();
    if (Number.isFinite(fromMs) && Number.isFinite(toMs) && toMs > fromMs) {
      // 最长限制 366 天防止极端查询
      const clampedFrom = Math.max(fromMs, toMs - 366 * 86400 * 1000);
      return {
        range: "custom",
        ms: Math.max(toMs - clampedFrom, 60 * 1000),
        sinceIso: new Date(clampedFrom).toISOString(),
        untilIso: new Date(toMs).toISOString(),
        isCustom: true,
      };
    }
  }
  const preset = parseRangeMs(params.get("range"), fallback);
  return {
    range: preset.range,
    ms: preset.ms,
    sinceIso: preset.sinceIso,
    untilIso: new Date().toISOString(),
    isCustom: false,
  };
}
