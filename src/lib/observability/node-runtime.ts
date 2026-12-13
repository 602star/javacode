import { monitorEventLoopDelay, performance, type IntervalHistogram } from "node:perf_hooks";

/**
 * Node.js 进程运行时指标采集（设计基线 5.1）。
 *
 * - 区分 RSS / Heap / External / ArrayBuffers；
 * - process_cpu_percent_one_core 按单核基准计算（可超过 100%，不无声归一）；
 * - Event Loop Delay 使用 monitorEventLoopDelay()（纳秒转毫秒），每次采样后 reset；
 * - Event Loop Utilization 使用 performance.eventLoopUtilization() 差分。
 */

export type NodeRuntimeSnapshot = {
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  arrayBuffersBytes: number;
  /** 单核基准 CPU 忙碌百分比（多核并发时可超过 100） */
  cpuPercentOneCore: number;
  eventLoopDelayP95Ms: number;
  eventLoopDelayP99Ms: number;
  eventLoopUtilization: number;
  uptimeSeconds: number;
  pid: number;
  nodeVersion: string;
};

type State = {
  eld: IntervalHistogram | null;
  lastCpu: NodeJS.CpuUsage;
  lastCpuAt: number;
  lastElu: ReturnType<typeof performance.eventLoopUtilization>;
};

const g = globalThis as unknown as { __obsNodeRuntimeState?: State };

function getState(): State {
  if (!g.__obsNodeRuntimeState) {
    let eld: IntervalHistogram | null = null;
    try {
      eld = monitorEventLoopDelay({ resolution: 20 });
      eld.enable();
    } catch {
      eld = null;
    }
    g.__obsNodeRuntimeState = {
      eld,
      lastCpu: process.cpuUsage(),
      lastCpuAt: Date.now(),
      lastElu: performance.eventLoopUtilization(),
    };
  }
  return g.__obsNodeRuntimeState;
}

export function sampleNodeRuntime(): NodeRuntimeSnapshot {
  const st = getState();
  const mem = process.memoryUsage();
  const now = Date.now();

  // CPU 单核百分比差分
  const deltaMs = Math.max(now - st.lastCpuAt, 1);
  const cpuDiff = process.cpuUsage(st.lastCpu);
  const cpuUsedMs = (cpuDiff.user + cpuDiff.system) / 1000;
  const cpuPercentOneCore = Math.round((cpuUsedMs / deltaMs) * 1000) / 10;
  st.lastCpu = process.cpuUsage();
  st.lastCpuAt = now;

  // ELU 差分
  const nextElu = performance.eventLoopUtilization();
  const eluDiff = performance.eventLoopUtilization(nextElu, st.lastElu);
  st.lastElu = nextElu;
  const eventLoopUtilization = Math.round(eluDiff.utilization * 1000) / 1000;

  // Event Loop Delay（纳秒 -> 毫秒）
  let p95Ms = 0;
  let p99Ms = 0;
  if (st.eld) {
    const raw95 = st.eld.percentile(95);
    const raw99 = st.eld.percentile(99);
    p95Ms = Number.isFinite(raw95) ? Math.round((raw95 / 1e6) * 100) / 100 : 0;
    p99Ms = Number.isFinite(raw99) ? Math.round((raw99 / 1e6) * 100) / 100 : 0;
    st.eld.reset();
  }

  return {
    rssBytes: mem.rss,
    heapUsedBytes: mem.heapUsed,
    heapTotalBytes: mem.heapTotal,
    externalBytes: mem.external,
    arrayBuffersBytes: mem.arrayBuffers,
    cpuPercentOneCore: Number.isFinite(cpuPercentOneCore) ? cpuPercentOneCore : 0,
    eventLoopDelayP95Ms: Math.max(0, p95Ms),
    eventLoopDelayP99Ms: Math.max(0, p99Ms),
    eventLoopUtilization: Number.isFinite(eventLoopUtilization) ? eventLoopUtilization : 0,
    uptimeSeconds: Math.round(process.uptime()),
    pid: process.pid,
    nodeVersion: process.version,
  };
}

export function shutdownNodeRuntimeMonitor(): void {
  if (g.__obsNodeRuntimeState?.eld) {
    try {
      g.__obsNodeRuntimeState.eld.disable();
    } catch {
      // ignore
    }
  }
}
