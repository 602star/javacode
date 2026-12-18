"use client";

import { STATUS_META, isExpired, type CodeRow } from "./types";

export default function CodesTable({
  loading,
  codes,
  selectedIds,
  copiedId,
  onToggleSelectAll,
  onToggleSelect,
  onCopyCode,
  onAction,
  onRemove,
}: {
  loading: boolean;
  codes: CodeRow[];
  selectedIds: number[];
  copiedId: number | null;
  onToggleSelectAll: () => void;
  onToggleSelect: (id: number) => void;
  onCopyCode: (id: number, code: string) => void;
  onAction: (id: number, act: string) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full min-w-[780px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="w-10 px-4 py-3">
              <input
                type="checkbox"
                aria-label="全选当前页"
                checked={codes.length > 0 && selectedIds.length === codes.length}
                onChange={onToggleSelectAll}
              />
            </th>
            <th className="px-4 py-3 font-medium">兑换码</th>
            <th className="px-4 py-3 font-medium">关联项目</th>
            <th className="px-4 py-3 font-medium">备注 / 有效期</th>
            <th className="px-4 py-3 font-medium">状态</th>
            <th className="px-4 py-3 font-medium">兑换时间</th>
            <th className="px-4 py-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={7} className="px-4 py-10 text-center text-muted">
                加载中...
              </td>
            </tr>
          ) : codes.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-4 py-10 text-center text-muted">
                暂无匹配的兑换码
              </td>
            </tr>
          ) : (
            codes.map((c) => {
              const expired = c.status === "unused" && isExpired(c.expires_at);
              return (
                <tr
                  key={c.id}
                  className="border-b border-line last:border-0 hover:bg-bg/40"
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`选择 ${c.code}`}
                      checked={selectedIds.includes(c.id)}
                      onChange={() => onToggleSelect(c.id)}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-ink">
                        {c.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCopyCode(c.id, c.code)}
                        title="复制兑换码"
                        className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                          copiedId === c.id
                            ? "border-success/40 bg-success/10 text-success"
                            : "border-line bg-bg text-muted hover:border-primary hover:text-primary"
                        }`}
                      >
                        {copiedId === c.id ? "✓ 已复制" : "复制"}
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {c.code_type === "any" && c.project_id === "*" ? (
                      <span className="rounded bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                        🌟 全站通兑（任选 1 项）
                      </span>
                    ) : c.code_type === "bundle" ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                          📦 套餐
                        </span>
                        <span>
                          {c.project_title || c.project_id} 等{" "}
                          {(() => {
                            try {
                              const arr = JSON.parse(c.bundle_project_ids || "[]");
                              return Array.isArray(arr) ? arr.length : 1;
                            } catch {
                              return 1;
                            }
                          })()}{" "}
                          项
                        </span>
                      </span>
                    ) : (
                      <span>
                        {c.code_type === "any" && (
                          <span className="mr-1 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            通兑已选
                          </span>
                        )}
                        {c.project_title || c.project_id}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    <div>{c.note || <span className="text-muted">—</span>}</div>
                    {c.expires_at && (
                      <div
                        className={`mt-0.5 text-[11px] ${
                          expired ? "font-medium text-red-500" : "text-amber-700"
                        }`}
                      >
                        止 {c.expires_at.slice(0, 10)}
                        {expired ? "（已过期）" : ""}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_META[c.status]?.cls}`}
                      >
                        {STATUS_META[c.status]?.label || c.status}
                      </span>
                      {expired && (
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                          已过期
                        </span>
                      )}
                      {c.issued_order_no && (
                        <span
                          className="rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-700"
                          title={`已通过发卡 API 发出，订单号：${c.issued_order_no}`}
                        >
                          已发卡:{c.issued_order_no.slice(0, 14)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {c.redeemed_at || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2 text-xs">
                      {c.status === "unused" && (
                        <button
                          onClick={() => onAction(c.id, "use")}
                          className="text-success hover:underline"
                        >
                          核销
                        </button>
                      )}
                      {c.status === "used" && (
                        <button
                          onClick={() => onAction(c.id, "reset")}
                          className="text-primary hover:underline"
                        >
                          重置
                        </button>
                      )}
                      {c.status === "unused" && (
                        <button
                          onClick={() => onAction(c.id, "disable")}
                          className="text-muted hover:underline"
                        >
                          禁用
                        </button>
                      )}
                      {c.status === "disabled" && (
                        <button
                          onClick={() => onAction(c.id, "enable")}
                          className="text-success hover:underline"
                        >
                          启用
                        </button>
                      )}
                      <button
                        onClick={() => onRemove(c.id)}
                        className="text-red-500 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
