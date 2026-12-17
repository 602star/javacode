"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { formatBytes } from "@/lib/format";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type BackupItem = {
  name: string;
  sizeBytes: number;
  createdAt: string;
};

type OrphanFile = {
  id: string;
  area: "covers" | "delivery";
  shared?: boolean;
  recent?: boolean;
  sizeBytes: number;
  mtime: string;
};

type DiskUsage = {
  dbBytes: number;
  backupsBytes: number;
  deliveryBytes: number;
  coversBytes: number;
};

type IpRule = {
  id: number;
  ip: string;
  reason: string | null;
  created_by: string | null;
  created_at: string;
};

export default function MaintenancePanel() {
  const { toast, confirmDialog } = useAdminFeedback();
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [diskUsage, setDiskUsage] = useState<DiskUsage | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoringName, setRestoringName] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState("");

  const [ipList, setIpList] = useState<IpRule[]>([]);
  const [newIp, setNewIp] = useState("");
  const [newIpReason, setNewIpReason] = useState("");
  const [ipBusy, setIpBusy] = useState(false);

  const [orphans, setOrphans] = useState<OrphanFile[] | null>(null);
  const [orphanBytes, setOrphanBytes] = useState(0);
  const [skippedRecent, setSkippedRecent] = useState(0);
  const [selectedOrphans, setSelectedOrphans] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [orphanMsg, setOrphanMsg] = useState("");

  const { loading: loadingBackups, refresh: loadBackups } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/system/backups");
      return await res.json();
    },
    [],
    (data: { backups?: BackupItem[]; diskUsage?: DiskUsage }) => {
      setBackups(data.backups || []);
      if (data.diskUsage) setDiskUsage(data.diskUsage);
    }
  );

  const { refresh: loadIpList } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/system/ip-blacklist");
      return await res.json();
    },
    [],
    (data: { list?: IpRule[] }) => setIpList(data.list || [])
  );

  async function restoreBackup(name: string) {
    const ok = await confirmDialog({
      title: "恢复历史数据库备份",
      message: `确定将当前数据库恢复为「${name}」？\n\n系统会先校验备份完整性并自动保存一份当前库的回滚点（pre-restore-*.db）。`,
      danger: true,
      confirmText: "确认恢复",
    });
    if (!ok) return;
    setRestoringName(name);
    setBackupMsg("");
    try {
      const res = await fetch(
        `/api/admin/system/backups/${encodeURIComponent(name)}`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = data.message || `已恢复至 ${name}`;
        setBackupMsg(msg);
        toast(msg);
        loadBackups();
      } else {
        const err = data.error || "恢复失败";
        setBackupMsg(err);
        toast(err, "error");
      }
    } finally {
      setRestoringName(null);
    }
  }

  async function addIpBlock(e: React.FormEvent) {
    e.preventDefault();
    if (!newIp.trim()) return;
    setIpBusy(true);
    try {
      const res = await fetch("/api/admin/system/ip-blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip: newIp.trim(), reason: newIpReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(`已拉黑 IP ${newIp.trim()}`);
        setNewIp("");
        setNewIpReason("");
        loadIpList();
      } else {
        toast(data.error || "添加失败", "error");
      }
    } finally {
      setIpBusy(false);
    }
  }

  async function removeIpBlock(ip: string) {
    const res = await fetch(
      `/api/admin/system/ip-blacklist?ip=${encodeURIComponent(ip)}`,
      { method: "DELETE" }
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(`已解封 IP ${ip}`);
      loadIpList();
    } else {
      toast(data.error || "解封失败", "error");
    }
  }

  async function createBackup() {
    setCreatingBackup(true);
    setBackupMsg("");
    try {
      const res = await fetch("/api/admin/system/backups", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = `已生成备份 ${data.backup?.name}（${formatBytes(data.backup?.sizeBytes || 0)}）`;
        setBackupMsg(msg);
        toast(msg);
        loadBackups();
      } else {
        const err = data.error || "备份失败";
        setBackupMsg(err);
        toast(err, "error");
      }
    } finally {
      setCreatingBackup(false);
    }
  }

  async function deleteBackup(name: string) {
    const ok = await confirmDialog({
      title: "删除历史备份",
      message: `确定删除历史备份「${name}」？此操作不可恢复。`,
      danger: true,
      confirmText: "删除",
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/system/backups/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast(`已删除备份「${name}」`);
      loadBackups();
    } else {
      toast(data.error || "删除备份失败", "error");
    }
  }

  async function scanOrphans() {
    setScanning(true);
    setOrphanMsg("");
    try {
      const res = await fetch("/api/admin/system/orphans");
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const list: OrphanFile[] = data.orphans || [];
        setOrphans(list);
        setOrphanBytes(data.totalBytes || 0);
        setSkippedRecent(data.skippedRecentCount || 0);
        // 通用共享目录 delivery/shared/ 默认不勾选，避免误删待复用的公共资料
        setSelectedOrphans(list.filter((f) => !f.shared).map((f) => f.id));
      } else {
        setOrphanMsg(data.error || "扫描失败");
      }
    } finally {
      setScanning(false);
    }
  }

  async function cleanOrphans() {
    if (selectedOrphans.length === 0) return;
    const ok = await confirmDialog({
      title: "清理闲置文件",
      message: `确定永久删除选中的 ${selectedOrphans.length} 个未引用文件？此操作不可撤销。`,
      danger: true,
      confirmText: "确认清理",
    });
    if (!ok) return;
    setCleaning(true);
    setOrphanMsg("");
    try {
      const res = await fetch("/api/admin/system/orphans", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedOrphans }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = `已清理 ${data.deleted ?? 0} 个闲置文件，释放 ${formatBytes(data.reclaimedBytes || 0)}`;
        setOrphanMsg(msg);
        toast(msg);
        await scanOrphans();
      } else {
        const err = data.error || "清理失败";
        setOrphanMsg(err);
        toast(err, "error");
      }
    } finally {
      setCleaning(false);
    }
  }

  return (
    <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* 数据库在线备份 */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">
              💾 数据库在线备份
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              基于 SQLite 在线备份 API（WAL 安全），支持一键生成与下载。
            </p>
          </div>
          <button
            type="button"
            onClick={createBackup}
            disabled={creatingBackup}
            className="shrink-0 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            {creatingBackup ? "备份中..." : "立即备份"}
          </button>
        </div>

        {backupMsg && (
          <p className="mt-3 rounded-lg bg-bg px-3 py-2 text-xs text-ink-soft">
            {backupMsg}
          </p>
        )}

        {diskUsage && (
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-line bg-bg p-2.5 text-[11px] sm:grid-cols-4">
            <div>
              <div className="text-muted">数据库</div>
              <div className="font-semibold text-ink">{formatBytes(diskUsage.dbBytes)}</div>
            </div>
            <div>
              <div className="text-muted">历史备份</div>
              <div className="font-semibold text-ink">{formatBytes(diskUsage.backupsBytes)}</div>
            </div>
            <div>
              <div className="text-muted">交付包</div>
              <div className="font-semibold text-ink">{formatBytes(diskUsage.deliveryBytes)}</div>
            </div>
            <div>
              <div className="text-muted">封面/相册</div>
              <div className="font-semibold text-ink">{formatBytes(diskUsage.coversBytes)}</div>
            </div>
          </div>
        )}

        <div className="mt-4 max-h-64 overflow-y-auto rounded-xl border border-line">
          {loadingBackups ? (
            <div className="p-4 text-center text-xs text-muted">加载中...</div>
          ) : backups.length === 0 ? (
            <div className="p-4 text-center text-xs text-muted">
              暂无历史备份，点击右上角「立即备份」生成首份备份。
            </div>
          ) : (
            <ul className="divide-y divide-line text-xs">
              {backups.map((b) => (
                <li
                  key={b.name}
                  className="flex items-center justify-between gap-2 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono font-medium text-ink">
                      {b.name}
                    </div>
                    <div className="text-[11px] text-muted">
                      {formatBytes(b.sizeBytes)} ·{" "}
                      {new Date(b.createdAt).toLocaleString("zh-CN")}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={`/api/admin/system/backups/${encodeURIComponent(b.name)}`}
                      className="rounded-md border border-line px-2 py-1 text-primary hover:border-primary"
                    >
                      下载
                    </a>
                    <button
                      type="button"
                      disabled={restoringName === b.name}
                      onClick={() => restoreBackup(b.name)}
                      className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                    >
                      {restoringName === b.name ? "恢复中..." : "恢复"}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteBackup(b.name)}
                      className="text-red-500 hover:underline"
                    >
                      删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 闲置（孤儿）文件扫描与清理 */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">
              🧹 闲置文件清理
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              扫描封面/相册与交付包目录中不再被任何项目或设置引用的旧文件。
            </p>
          </div>
          <button
            type="button"
            onClick={scanOrphans}
            disabled={scanning}
            className="shrink-0 rounded-lg border border-line bg-bg px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
          >
            {scanning ? "扫描中..." : "扫描闲置文件"}
          </button>
        </div>

        {orphanMsg && (
          <p className="mt-3 rounded-lg bg-bg px-3 py-2 text-xs text-ink-soft">
            {orphanMsg}
          </p>
        )}

        {orphans !== null && (
          <div className="mt-4">
            {orphans.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-success">
                ✓ 目录很干净，未发现闲置文件
                {skippedRecent > 0 && (
                  <p className="mt-1 text-[11px] text-muted">
                    （已自动保护 {skippedRecent} 个 24 小时内新上传的文件）
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="mb-2 flex items-center justify-between text-xs text-muted">
                  <span>
                    发现 {orphans.length} 个闲置文件，共 {formatBytes(orphanBytes)}
                    {skippedRecent > 0 && `（已保护 ${skippedRecent} 个 24h 内新文件）`}
                  </span>
                  <button
                    type="button"
                    disabled={cleaning || selectedOrphans.length === 0}
                    onClick={cleanOrphans}
                    className="rounded-md bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {cleaning
                      ? "清理中..."
                      : `清理选中 (${selectedOrphans.length})`}
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
                  <ul className="divide-y divide-line text-xs">
                    {orphans.map((f) => (
                      <li
                        key={f.id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <label className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedOrphans.includes(f.id)}
                            onChange={() =>
                              setSelectedOrphans((prev) =>
                                prev.includes(f.id)
                                  ? prev.filter((x) => x !== f.id)
                                  : [...prev, f.id]
                              )
                            }
                          />
                          {f.shared && (
                            <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              共享资源
                            </span>
                          )}
                          <span className="truncate font-mono text-ink">
                            {f.id}
                          </span>
                        </label>
                        <span className="shrink-0 text-[11px] text-muted">
                          {formatBytes(f.sizeBytes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {/* IP 黑名单管理 */}
      <div className="rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
        <h2 className="font-display text-lg font-semibold text-ink">
          🚫 IP 黑名单（防刷接口 / 盗链封禁）
        </h2>
        <p className="mt-0.5 text-xs text-muted">
          加入黑名单的 IP 将被直接拦截访问兑换、登录与文件下载接口（5 秒内自动生效）。
        </p>

        <form onSubmit={addIpBlock} className="mt-3 flex flex-wrap gap-2">
          <input
            required
            value={newIp}
            onChange={(e) => setNewIp(e.target.value)}
            placeholder="IP 地址，如 203.0.113.42"
            className="w-48 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink focus:border-primary focus:outline-none"
          />
          <input
            value={newIpReason}
            onChange={(e) => setNewIpReason(e.target.value)}
            placeholder="封禁原因（选填，如 异常高频刷兑换码）"
            className="min-w-[200px] flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-xs text-ink focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={ipBusy || !newIp.trim()}
            className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
          >
            拉黑 IP
          </button>
        </form>

        {ipList.length > 0 && (
          <div className="mt-3 divide-y divide-line rounded-xl border border-line text-xs">
            {ipList.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-ink">{r.ip}</span>
                  {r.reason && (
                    <span className="ml-2 text-ink-soft">{r.reason}</span>
                  )}
                  <span className="ml-2 text-[11px] text-muted">
                    {r.created_at}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeIpBlock(r.ip)}
                  className="shrink-0 text-primary hover:underline"
                >
                  解封
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
