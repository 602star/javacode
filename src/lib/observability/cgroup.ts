import fs from "node:fs";

/**
 * Linux cgroup v2 / v1 容器资源读取（设计基线 5.2 / 13.2）。
 *
 * 核心原则：
 * - 绝不把进程 RSS、容器 cgroup 内存、宿主机内存混为一谈；
 * - 无内存限额（cgroup v2 为 "max" 或 v1 为超大哨兵值）时，limitBytes 与 usagePercent 必须为 null，
 *   绝不拿容器用量除以宿主机总内存来伪造百分比；
 * - 非 Linux 环境（如 macOS/Windows 本地开发）返回 source: 'unavailable'。
 */

export type CgroupMemorySnapshot = {
  source: "cgroup_v2" | "cgroup_v1" | "unavailable";
  usedBytes: number | null;
  limitBytes: number | null;
  usagePercent: number | null;
  note: string | null;
};

function readText(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8").trim();
  } catch {
    return null;
  }
}

export function sampleCgroupMemory(): CgroupMemorySnapshot {
  if (process.platform !== "linux") {
    return {
      source: "unavailable",
      usedBytes: null,
      limitBytes: null,
      usagePercent: null,
      note: `当前系统为 ${process.platform}，非 Linux 容器环境（无 cgroup 接口）`,
    };
  }

  // 优先 cgroup v2
  const v2Cur = readText("/sys/fs/cgroup/memory.current");
  if (v2Cur !== null) {
    const usedBytes = Number(v2Cur);
    const v2Max = readText("/sys/fs/cgroup/memory.max");
    const hasLimit = v2Max !== null && v2Max !== "max" && Number.isFinite(Number(v2Max));
    const limitBytes = hasLimit ? Number(v2Max) : null;
    const usagePercent =
      limitBytes && limitBytes > 0 && Number.isFinite(usedBytes)
        ? Math.round((usedBytes / limitBytes) * 1000) / 10
        : null;
    return {
      source: "cgroup_v2",
      usedBytes: Number.isFinite(usedBytes) ? usedBytes : null,
      limitBytes,
      usagePercent,
      note: hasLimit ? null : "容器未配置内存限额（memory.max = max）",
    };
  }

  // 兼容 cgroup v1
  const v1Cur = readText("/sys/fs/cgroup/memory/memory.usage_in_bytes");
  if (v1Cur !== null) {
    const usedBytes = Number(v1Cur);
    const v1Max = readText("/sys/fs/cgroup/memory/memory.limit_in_bytes");
    const rawLimit = v1Max !== null ? Number(v1Max) : NaN;
    // cgroup v1 未设上限时常为 >= 2^60 的哨兵值
    const hasLimit = Number.isFinite(rawLimit) && rawLimit > 0 && rawLimit < 1e15;
    const limitBytes = hasLimit ? rawLimit : null;
    const usagePercent =
      limitBytes && limitBytes > 0 && Number.isFinite(usedBytes)
        ? Math.round((usedBytes / limitBytes) * 1000) / 10
        : null;
    return {
      source: "cgroup_v1",
      usedBytes: Number.isFinite(usedBytes) ? usedBytes : null,
      limitBytes,
      usagePercent,
      note: hasLimit ? null : "容器未配置内存限额（cgroup v1 unlimited）",
    };
  }

  return {
    source: "unavailable",
    usedBytes: null,
    limitBytes: null,
    usagePercent: null,
    note: "未检测到 cgroup 内存统计文件",
  };
}
