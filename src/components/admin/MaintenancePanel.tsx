"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { formatBytes } from "@/lib/format";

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

export default function MaintenancePanel() {
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [backupMsg, setBackupMsg] = useState("");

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
    (data: { backups?: BackupItem[] }) => {
      setBackups(data.backups || []);
    }
  );

  async function createBackup() {
    setCreatingBackup(true);
    setBackupMsg("");
    try {
      const res = await fetch("/api/admin/system/backups", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setBackupMsg(`已生成备份 ${data.backup?.name}（${formatBytes(data.backup?.sizeBytes || 0)}）`);
        loadBackups();
      } else {
        setBackupMsg(data.error || "备份失败");
      }
    } finally {
      setCreatingBackup(false);
    }
  }

  async function deleteBackup(name: string) {
    if (!confirm(`确定删除历史备份「${name}」？`)) return;
    const res = await fetch(`/api/admin/system/backups/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    if (res.ok) loadBackups();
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
    if (
      !confirm(
        `确定永久删除选中的 ${selectedOrphans.length} 个未引用文件？此操作不可撤销。`
      )
    ) {
      return;
    }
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
        setOrphanMsg(
          `已清理 ${data.deleted ?? 0} 个闲置文件，释放 ${formatBytes(data.reclaimedBytes || 0)}`
        );
        await scanOrphans();
      } else {
        setOrphanMsg(data.error || "清理失败");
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
    </div>
  );
}
