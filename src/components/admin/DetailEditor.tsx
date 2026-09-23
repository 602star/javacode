"use client";

import type { ProjectDetail } from "@/lib/detail";
import { DIFFICULTY_LEVELS } from "@/lib/detail";

const inputCls =
  "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

const smallBtn =
  "shrink-0 rounded-md border border-line px-2 py-2 text-xs text-ink-soft transition-colors hover:border-red-300 hover:text-red-500";

// 多行文本 ↔ 字符串数组（保留空行，避免输入回车时被吞掉）
const toText = (arr: string[]) => arr.join("\n");
const toLines = (t: string) => t.split("\n");

export default function DetailEditor({
  value,
  onChange,
}: {
  value: ProjectDetail;
  onChange: (v: ProjectDetail) => void;
}) {
  const set = (patch: Partial<ProjectDetail>) => onChange({ ...value, ...patch });

  const setList = (
    key: "versions" | "highlights" | "included" | "topics",
    text: string
  ) => set({ [key]: toLines(text) } as Partial<ProjectDetail>);

  const setListKey = (
    key: "targetAudience" | "suitableFor" | "deliverablesFormat",
    text: string
  ) => set({ [key]: toLines(text) } as Partial<ProjectDetail>);

  return (
    <div className="rounded-xl border border-line bg-bg p-4">
      <h3 className="text-sm font-semibold text-ink">📄 详情内容</h3>
      <p className="mt-1 text-xs text-muted">
        前台项目详情页的展示模块，留空则不显示对应模块。
      </p>

      <div className="mt-3 space-y-3">
        {/* 技术栈 */}
        <details className="rounded-lg border border-line bg-surface" open>
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
            技术栈
            <span className="ml-2 text-xs text-muted">
              {value.techStack.length} 项
            </span>
          </summary>
          <div className="space-y-2 border-t border-line p-3">
            {value.techStack.map((row, i) => (
              <div key={i} className="flex gap-2">
                <input
                  value={row.label}
                  onChange={(e) => {
                    const next = [...value.techStack];
                    next[i] = { ...next[i], label: e.target.value };
                    set({ techStack: next });
                  }}
                  placeholder="标签，如 后端"
                  aria-label={`第 ${i + 1} 项技术栈名称`}
                  className={inputCls}
                />
                <input
                  value={row.value}
                  onChange={(e) => {
                    const next = [...value.techStack];
                    next[i] = { ...next[i], value: e.target.value };
                    set({ techStack: next });
                  }}
                  placeholder="说明，如 Spring Boot 3.2、MyBatis-Plus"
                  aria-label={`第 ${i + 1} 项技术栈说明`}
                  className={inputCls}
                />
                <button
                  type="button"
                  className={smallBtn}
                  aria-label="删除该技术栈项"
                  onClick={() =>
                    set({
                      techStack: value.techStack.filter((_, j) => j !== i),
                    })
                  }
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                set({ techStack: [...value.techStack, { label: "", value: "" }] })
              }
              className="rounded-md border border-dashed border-line px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              ➕ 添加一行
            </button>
          </div>
        </details>

        {/* 软件版本 */}
        <details className="rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
            软件版本
            <span className="ml-2 text-xs text-muted">
              {value.versions.filter((v) => v.trim()).length} 条
            </span>
          </summary>
          <div className="border-t border-line p-3">
            <textarea
              value={toText(value.versions)}
              onChange={(e) => setList("versions", e.target.value)}
              rows={4}
              placeholder={"JDK 21、Maven 3.8+、Node.js 18+\nMySQL 8.x"}
              className={inputCls}
            />
            <p className="mt-1 text-xs text-muted">每行一条</p>
          </div>
        </details>

        {/* 功能模块 */}
        <details className="rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
            功能模块
            <span className="ml-2 text-xs text-muted">
              {value.features.length} 组
            </span>
          </summary>
          <div className="space-y-3 border-t border-line p-3">
            {value.features.map((g, i) => (
              <div key={i} className="rounded-lg border border-line bg-bg p-3">
                <div className="flex gap-2">
                  <input
                    value={g.group}
                    onChange={(e) => {
                      const next = [...value.features];
                      next[i] = { ...next[i], group: e.target.value };
                      set({ features: next });
                    }}
                    placeholder="分组名，如 微信小程序 · 用户端"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    className={smallBtn}
                    onClick={() =>
                      set({ features: value.features.filter((_, j) => j !== i) })
                    }
                  >
                    ✕
                  </button>
                </div>
                <input
                  value={g.desc ?? ""}
                  onChange={(e) => {
                    const next = [...value.features];
                    next[i] = { ...next[i], desc: e.target.value };
                    set({ features: next });
                  }}
                  placeholder="分组说明（可选）"
                  className={`${inputCls} mt-2`}
                />
                <textarea
                  value={toText(g.items)}
                  onChange={(e) => {
                    const next = [...value.features];
                    next[i] = { ...next[i], items: toLines(e.target.value) };
                    set({ features: next });
                  }}
                  rows={5}
                  placeholder={"首页：城市切换、匹配推荐\n发现：多条件筛选与卡片列表"}
                  className={`${inputCls} mt-2`}
                />
                <p className="mt-1 text-xs text-muted">功能点每行一条</p>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                set({
                  features: [...value.features, { group: "", desc: "", items: [] }],
                })
              }
              className="rounded-md border border-dashed border-line px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              ➕ 添加功能组
            </button>
          </div>
        </details>

        {/* 简单列表：核心亮点 / 资料包含 / 适用选题方向 */}
        {(
          [
            { key: "highlights", label: "核心亮点", ph: "完整业务闭环：浏览 → 申请 → 审核 → 交付" },
            { key: "included", label: "资料包含", ph: "完整源码（前端 + 后端 + 数据库脚本）" },
            { key: "topics", label: "适用选题方向", ph: "前后端分离的完整信息系统毕设" },
          ] as const
        ).map((s) => (
          <details key={s.key} className="rounded-lg border border-line bg-surface">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
              {s.label}
              <span className="ml-2 text-xs text-muted">
                {value[s.key].filter((v) => v.trim()).length} 条
              </span>
            </summary>
            <div className="border-t border-line p-3">
              <textarea
                value={toText(value[s.key])}
                onChange={(e) => setList(s.key, e.target.value)}
                rows={4}
                placeholder={s.ph}
                className={inputCls}
              />
              <p className="mt-1 text-xs text-muted">每行一条</p>
            </div>
          </details>
        ))}

        {/* 难度等级 */}
        <details className="rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
            难度等级
            <span className="ml-2 text-xs text-muted">
              {value.difficulty ?? "未设置"}
            </span>
          </summary>
          <div className="border-t border-line p-3">
            <select
              value={value.difficulty ?? ""}
              onChange={(e) =>
                set({
                  difficulty: (e.target.value || undefined) as
                    | ProjectDetail["difficulty"]
                    | undefined,
                })
              }
              className={inputCls}
            >
              <option value="">不显示</option>
              {DIFFICULTY_LEVELS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </details>

        {/* 决策辅助：适用人群 / 适用专业 / 交付物形态 */}
        {(
          [
            { key: "targetAudience", label: "适用人群", ph: "计算机相关专业毕业设计" },
            { key: "suitableFor", label: "适用专业", ph: "软件工程" },
            { key: "deliverablesFormat", label: "交付物形态", ph: "完整源码" },
          ] as const
        ).map((s) => (
          <details key={s.key} className="rounded-lg border border-line bg-surface">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
              {s.label}
              <span className="ml-2 text-xs text-muted">
                {(value[s.key] ?? []).filter((v) => v.trim()).length} 条
              </span>
            </summary>
            <div className="border-t border-line p-3">
              <textarea
                value={toText(value[s.key] ?? [])}
                onChange={(e) => setListKey(s.key, e.target.value)}
                rows={3}
                placeholder={s.ph}
                className={inputCls}
              />
              <p className="mt-1 text-xs text-muted">每行一条</p>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
