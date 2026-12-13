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
  };
  const key = raw && raw in map ? raw : fallback;
  const ms = map[key];
  return {
    range: key,
    ms,
    sinceIso: new Date(Date.now() - ms).toISOString(),
  };
}
