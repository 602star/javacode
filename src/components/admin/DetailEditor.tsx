"use client";

import { useState } from "react";
import {
  DIFFICULTY_LEVELS,
  isEmptyDetail,
  normalizeDetail,
  type ProjectDetail,
} from "@/lib/detail";
import ProjectDetailSections from "@/components/ProjectDetailSections";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

const inputCls =
  "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

const smallBtn =
  "shrink-0 rounded-md border border-line px-2 py-2 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-35";

const dangerBtn =
  "shrink-0 rounded-md border border-line px-2 py-2 text-xs text-ink-soft transition-colors hover:border-red-300 hover:text-red-500";

// 多行文本 ↔ 字符串数组（保留空行，避免输入回车时被吞掉）
const toText = (arr: string[]) => arr.join("\n");
const toLines = (t: string) => t.split("\n");

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// 常用项快捷点选 Chip
const QUICK_CHIPS: Partial<
  Record<
    | "versions"
    | "included"
    | "targetAudience"
    | "suitableFor"
    | "deliverablesFormat",
    string[]
  >
> = {
  versions: [
    "JDK 17 / 21",
    "MySQL 8.0",
    "Node.js 18+",
    "Maven 3.8+",
    "Redis 7",
    "Python 3.10+",
  ],
  included: [
    "完整源码（前端 + 后端 + 数据库脚本）",
    "数据库 SQL 脚本与初始测试数据",
    "本地部署与运行说明文档",
    "接口文档 / 系统设计说明",
    "答辩 PPT 模板",
  ],
  targetAudience: [
    "计算机相关专业毕业设计",
    "课程设计与大作业参考",
    "全栈项目实战学习",
  ],
  suitableFor: [
    "计算机科学与技术",
    "软件工程",
    "信息管理与信息系统",
    "数据科学与大数据技术",
    "网络工程",
  ],
  deliverablesFormat: [
    "完整源码",
    "SQL 脚本",
    "部署文档",
    "演示视频",
    "答辩 PPT",
    "论文参考",
  ],
};

// 内置详情骨架模板
const DETAIL_TEMPLATES: Record<string, { label: string; detail: ProjectDetail }> = {
  java_web: {
    label: "Java 前后端分离（SpringBoot + Vue3）",
    detail: {
      techStack: [
        { label: "后端", value: "Spring Boot 3、MyBatis-Plus、Spring Security / JWT" },
        { label: "前端", value: "Vue 3、Vite、Element Plus、Pinia" },
        { label: "数据库", value: "MySQL 8.0、Redis" },
      ],
      versions: ["JDK 17 / 21", "Maven 3.8+", "Node.js 18+", "MySQL 8.0"],
      features: [
        {
          group: "用户端（Web 前台）",
          desc: "面向普通用户的核心业务浏览与交互界面",
          items: [
            "注册登录、个人中心与密码修改",
            "首页展示、多条件检索与详情查看",
            "核心业务提交、进度跟踪与历史记录",
          ],
        },
        {
          group: "管理端（后台管理系统）",
          desc: "面向管理员的数据维护、审核与统计",
          items: [
            "数据概览仪表盘与趋势图表",
            "用户管理、角色权限与操作日志",
            "核心业务数据增删改查与状态审核",
          ],
        },
      ],
      highlights: [
        "完整前后端分离架构，目录清晰、注释完善，易于二次开发",
        "内置初始化 SQL 与测试数据，开箱即可本地运行演示",
        "权限校验与接口异常处理规范，适合直接作为毕设答辩展示",
      ],
      included: [
        "完整源码（前端 + 后端 + 数据库脚本）",
        "数据库 SQL 脚本与初始测试数据",
        "本地部署与运行说明文档",
      ],
      topics: ["前后端分离信息管理系统毕设", "Spring Boot + Vue3 综合实战项目"],
      difficulty: "进阶",
      targetAudience: ["计算机相关专业毕业设计", "Java 全栈实战学习"],
      suitableFor: ["计算机科学与技术", "软件工程", "信息管理与信息系统"],
      deliverablesFormat: ["完整源码", "SQL 脚本", "部署文档"],
      notes: "测试账号：\n管理员：admin / 123456\n普通用户：user / 123456",
    },
  },
  miniprogram: {
    label: "微信小程序（前后端 + 管理端）",
    detail: {
      techStack: [
        { label: "小程序端", value: "微信小程序原生 / uni-app" },
        { label: "管理后台", value: "Vue 3、Element Plus" },
        { label: "后端服务", value: "Spring Boot、MyBatis-Plus、MySQL 8.0" },
      ],
      versions: ["微信开发者工具（最新版）", "JDK 17", "Node.js 18+", "MySQL 8.0"],
      features: [
        {
          group: "微信小程序 · 用户端",
          desc: "移动端核心使用入口",
          items: [
            "微信快捷登录与个人资料维护",
            "首页轮播、分类筛选与关键词搜索",
            "在线预约 / 下单、状态查询与消息通知",
          ],
        },
        {
          group: "Web 管理后台",
          desc: "业务运营与数据统计",
          items: [
            "轮播图、分类与内容配置管理",
            "订单 / 申请审核与状态流转",
            "用户管理与基础数据统计",
          ],
        },
      ],
      highlights: [
        "小程序 + 管理后台 + 后端 API 三端闭环，业务流程完整",
        "界面美观清爽，微信开发者工具导入即可预览效果",
      ],
      included: [
        "完整源码（小程序 + 管理后台 + 后端 + SQL）",
        "数据库 SQL 脚本与初始测试数据",
        "本地部署与运行说明文档",
      ],
      topics: ["微信小程序移动应用毕设", "O2O 服务预约 / 校园生活类小程序"],
      difficulty: "进阶",
      targetAudience: ["计算机相关专业毕业设计", "小程序全栈开发学习"],
      suitableFor: ["计算机科学与技术", "软件工程", "移动应用开发"],
      deliverablesFormat: ["完整源码", "SQL 脚本", "部署文档"],
      notes: "演示提示：请在微信开发者工具中勾选「不校验合法域名」进行本地联调。",
    },
  },
  python_ai: {
    label: "Python / AI 数据分析应用",
    detail: {
      techStack: [
        { label: "后端与算法", value: "Python 3.10+、FastAPI / Flask / Django" },
        { label: "前端展示", value: "Vue 3 / ECharts 数据可视化" },
        { label: "数据存储", value: "MySQL / SQLite" },
      ],
      versions: ["Python 3.10+", "Node.js 18+", "MySQL 8.0 / SQLite"],
      features: [
        {
          group: "核心算法与数据处理",
          items: [
            "数据清洗、特征提取与模型推理接口",
            "批量数据导入导出与结果持久化",
          ],
        },
        {
          group: "可视化与管理端",
          items: [
            "多维度 ECharts 图表分析与大屏展示",
            "历史预测记录查询与参数配置",
          ],
        },
      ],
      highlights: [
        "完整 Python 依赖清单（requirements.txt），一键配置虚拟环境",
        "含样例数据集与可视化图表，答辩演示直观清晰",
      ],
      included: [
        "完整源码与模型/样例数据集",
        "Python 依赖清单与运行说明文档",
      ],
      topics: ["Python 数据分析与可视化毕设", "AI 智能推荐 / 预测系统"],
      difficulty: "进阶",
      targetAudience: ["计算机相关专业毕业设计", "数据科学 / AI 课程设计"],
      suitableFor: ["数据科学与大数据技术", "人工智能", "计算机科学与技术"],
      deliverablesFormat: ["完整源码", "样例数据", "部署文档"],
    },
  },
};

function buildAiPrompt(title?: string, summary?: string): string {
  const ctx =
    title || summary
      ? `\n项目信息：\n- 标题：${title || "（请补充）"}\n- 简介：${summary || "（请补充）"}\n`
      : "\n请根据我接下来提供的项目介绍生成。\n";
  return `请为我的软件源码展示站生成一份项目详情 JSON，只输出合法 JSON（不要多余解释），字段规范如下：
${ctx}
{
  "difficulty": "入门 | 进阶 | 高级",
  "techStack": [
    { "label": "后端", "value": "Spring Boot 3.2、MyBatis-Plus" },
    { "label": "前端", "value": "Vue 3、Element Plus" }
  ],
  "versions": ["JDK 17", "Node.js 18+", "MySQL 8.0"],
  "features": [
    {
      "group": "用户端",
      "desc": "可选的分组说明",
      "items": ["功能点 1", "功能点 2"]
    }
  ],
  "highlights": ["核心亮点 1", "核心亮点 2"],
  "included": ["完整源码", "数据库 SQL 脚本", "本地部署文档"],
  "topics": ["适用选题方向 1", "适用选题方向 2"],
  "targetAudience": ["计算机相关专业毕业设计"],
  "suitableFor": ["计算机科学与技术", "软件工程"],
  "deliverablesFormat": ["完整源码", "SQL 脚本", "部署文档"],
  "notes": "可选：测试账号、启动说明或特别提示（支持换行）"
}`;
}

function stripMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const m = trimmed.match(/^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/i);
  return m ? m[1].trim() : trimmed;
}

export type ExistingProjectDetailOption = {
  id: string;
  title: string;
  detail: ProjectDetail;
};

export default function DetailEditor({
  value,
  onChange,
  projectTitle,
  projectSummary,
  existingProjects = [],
}: {
  value: ProjectDetail;
  onChange: (v: ProjectDetail) => void;
  projectTitle?: string;
  projectSummary?: string;
  existingProjects?: ExistingProjectDetailOption[];
}) {
  const { toast, confirmDialog } = useAdminFeedback();
  const [mode, setMode] = useState<"visual" | "json" | "preview">("visual");
  const [jsonText, setJsonText] = useState("");
  const [jsonDirty, setJsonDirty] = useState(false);
  const [jsonError, setJsonError] = useState("");
  const [jsonSuccess, setJsonSuccess] = useState("");
  const [promptCopied, setPromptCopied] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  // 控制所有 <details> 的批量展开/收起
  const [expandState, setExpandState] = useState<{ open: boolean; ver: number }>({
    open: false,
    ver: 0,
  });

  const set = (patch: Partial<ProjectDetail>) => onChange({ ...value, ...patch });

  const setList = (
    key: "versions" | "highlights" | "included" | "topics",
    text: string
  ) => set({ [key]: toLines(text) } as Partial<ProjectDetail>);

  const setListKey = (
    key: "targetAudience" | "suitableFor" | "deliverablesFormat",
    text: string
  ) => set({ [key]: toLines(text) } as Partial<ProjectDetail>);

  const appendChip = (
    key:
      | "versions"
      | "included"
      | "targetAudience"
      | "suitableFor"
      | "deliverablesFormat",
    chip: string
  ) => {
    const current = (value[key] ?? []).filter((v) => v.trim() !== "");
    if (current.includes(chip)) return;
    set({ [key]: [...current, chip] } as Partial<ProjectDetail>);
  };

  async function switchMode(next: "visual" | "json" | "preview") {
    if (next === mode) return;
    if (mode === "json" && next !== "json" && jsonDirty) {
      const applied = applyJson();
      if (applied) {
        toast("已自动应用 JSON 改动");
      } else {
        const ok = await confirmDialog({
          title: "JSON 格式有误",
          message:
            "当前 JSON 存在语法错误，尚未应用到表单。确定放弃未应用的 JSON 改动并切换视图？",
          danger: true,
          confirmText: "放弃改动",
          cancelText: "留在 JSON 编辑",
        });
        if (!ok) return;
        setJsonDirty(false);
        setJsonError("");
      }
    }
    if (next === "json") {
      setJsonText(JSON.stringify(normalizeDetail(value), null, 2));
      setJsonDirty(false);
      setJsonError("");
      setJsonSuccess("");
    }
    setMode(next);
  }

  function applyJson(): boolean {
    setJsonError("");
    setJsonSuccess("");
    const cleaned = stripMarkdownFence(jsonText);
    if (!cleaned) {
      onChange(normalizeDetail({}));
      setJsonDirty(false);
      setJsonSuccess("已清空详情内容");
      return true;
    }
    try {
      const parsed = JSON.parse(cleaned);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("JSON 顶层必须是对象（{ ... }）");
        return false;
      }
      // 兼容用户不小心粘贴了包含 detail 字段的整条项目 JSON
      const candidate =
        "detail" in parsed &&
        parsed.detail &&
        typeof parsed.detail === "object" &&
        !Array.isArray(parsed.detail)
          ? parsed.detail
          : parsed;
      const normalized = normalizeDetail(candidate);
      onChange(normalized);
      setJsonText(JSON.stringify(normalized, null, 2));
      setJsonDirty(false);
      setJsonSuccess("已解析并同步到表单，可切换到「可视化编辑」或「实时预览」查看");
      return true;
    } catch (e) {
      setJsonError(
        `JSON 格式错误：${e instanceof Error ? e.message : "请检查括号与引号"}`
      );
      return false;
    }
  }

  async function copyAiPrompt() {
    try {
      await navigator.clipboard.writeText(
        buildAiPrompt(projectTitle, projectSummary)
      );
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 2000);
    } catch {
      toast("复制失败，请检查浏览器剪贴板权限", "error");
    }
  }

  async function copyCurrentJson() {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(normalizeDetail(value), null, 2)
      );
      setJsonCopied(true);
      setTimeout(() => setJsonCopied(false), 2000);
    } catch {
      toast("复制失败，请检查浏览器剪贴板权限", "error");
    }
  }

  async function applyTemplate(key: string) {
    const tpl = DETAIL_TEMPLATES[key];
    if (!tpl) return;
    if (!isEmptyDetail(normalizeDetail(value))) {
      const ok = await confirmDialog({
        title: "套用内置模板",
        message: `套用「${tpl.label}」模板将覆盖当前已填写的详情内容，确定继续？`,
        danger: true,
        confirmText: "覆盖并套用",
      });
      if (!ok) return;
    }
    onChange(normalizeDetail(tpl.detail));
    setExpandState((s) => ({ open: true, ver: s.ver + 1 }));
  }

  async function copyFromProject(projectId: string) {
    const src = existingProjects.find((p) => p.id === projectId);
    if (!src) return;
    if (!isEmptyDetail(normalizeDetail(value))) {
      const ok = await confirmDialog({
        title: "复制项目详情",
        message: `复制「${src.title}」的详情将覆盖当前已填写的详情内容，确定继续？`,
        danger: true,
        confirmText: "覆盖并复制",
      });
      if (!ok) return;
    }
    onChange(normalizeDetail(src.detail));
    setExpandState((s) => ({ open: true, ver: s.ver + 1 }));
  }

  const copyableProjects = existingProjects.filter(
    (p) => !isEmptyDetail(normalizeDetail(p.detail))
  );

  const normalizedPreview = normalizeDetail(value);

  return (
    <div className="rounded-xl border border-line bg-bg p-4">
      {/* 顶部栏：标题 + 模式切换 + AI 提示词 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">📄 详情内容</h3>
          <p className="mt-0.5 text-xs text-muted">
            前台项目详情页的展示模块，留空则不显示对应模块。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            {(
              [
                { id: "visual", label: "可视化编辑" },
                { id: "json", label: "JSON 编辑" },
                { id: "preview", label: "实时预览" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => void switchMode(tab.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  mode === tab.id
                    ? "bg-primary text-white"
                    : "text-ink-soft hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={copyAiPrompt}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            {promptCopied ? "✓ 已复制 AI 提示词" : "✨ 复制 AI 提示词"}
          </button>
        </div>
      </div>

      {/* 模式一：可视化编辑 */}
      {mode === "visual" && (
        <>
          {/* 快捷工具栏：模板 / 从已有项目复制 / 全部展开收起 */}
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs">
            <select
              defaultValue=""
              aria-label="套用内置模板"
              onChange={(e) => {
                if (e.target.value) applyTemplate(e.target.value);
                e.target.value = "";
              }}
              className="rounded-md border border-line bg-bg px-2 py-1 text-xs text-ink-soft focus:border-primary focus:outline-none"
            >
              <option value="">📋 套用内置模板...</option>
              {Object.entries(DETAIL_TEMPLATES).map(([k, t]) => (
                <option key={k} value={k}>
                  {t.label}
                </option>
              ))}
            </select>

            {copyableProjects.length > 0 && (
              <select
                defaultValue=""
                aria-label="从已有项目复制详情"
                onChange={(e) => {
                  if (e.target.value) copyFromProject(e.target.value);
                  e.target.value = "";
                }}
                className="max-w-[220px] rounded-md border border-line bg-bg px-2 py-1 text-xs text-ink-soft focus:border-primary focus:outline-none"
              >
                <option value="">📑 从已有项目复制详情...</option>
                {copyableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() =>
                setExpandState((s) => ({ open: !s.open, ver: s.ver + 1 }))
              }
              className="ml-auto rounded-md border border-line bg-bg px-2.5 py-1 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              {expandState.open ? "收起全部模块" : "展开全部模块"}
            </button>
          </div>

          <div key={expandState.ver} className="mt-3 space-y-3">
            {/* 技术栈 */}
            <details
              className="rounded-lg border border-line bg-surface"
              open={expandState.ver === 0 ? true : expandState.open}
            >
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
                      disabled={i === 0}
                      title="上移"
                      aria-label="上移该技术栈项"
                      onClick={() =>
                        set({ techStack: moveItem(value.techStack, i, i - 1) })
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={smallBtn}
                      disabled={i === value.techStack.length - 1}
                      title="下移"
                      aria-label="下移该技术栈项"
                      onClick={() =>
                        set({ techStack: moveItem(value.techStack, i, i + 1) })
                      }
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={dangerBtn}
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
                    set({
                      techStack: [...value.techStack, { label: "", value: "" }],
                    })
                  }
                  className="rounded-md border border-dashed border-line px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary"
                >
                  ➕ 添加一行
                </button>
              </div>
            </details>

            {/* 软件版本 */}
            <details
              className="rounded-lg border border-line bg-surface"
              open={expandState.open}
            >
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
                软件版本
                <span className="ml-2 text-xs text-muted">
                  {value.versions.filter((v) => v.trim()).length} 条
                </span>
              </summary>
              <div className="border-t border-line p-3">
                <QuickChips
                  chips={QUICK_CHIPS.versions ?? []}
                  selected={value.versions}
                  onPick={(c) => appendChip("versions", c)}
                />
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
            <details
              className="rounded-lg border border-line bg-surface"
              open={expandState.open}
            >
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
                功能模块
                <span className="ml-2 text-xs text-muted">
                  {value.features.length} 组
                </span>
              </summary>
              <div className="space-y-3 border-t border-line p-3">
                {value.features.map((g, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-line bg-bg p-3"
                  >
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
                        disabled={i === 0}
                        title="上移分组"
                        aria-label="上移该功能组"
                        onClick={() =>
                          set({ features: moveItem(value.features, i, i - 1) })
                        }
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className={smallBtn}
                        disabled={i === value.features.length - 1}
                        title="下移分组"
                        aria-label="下移该功能组"
                        onClick={() =>
                          set({ features: moveItem(value.features, i, i + 1) })
                        }
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className={dangerBtn}
                        aria-label="删除该功能组"
                        onClick={() =>
                          set({
                            features: value.features.filter((_, j) => j !== i),
                          })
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
                        next[i] = {
                          ...next[i],
                          items: toLines(e.target.value),
                        };
                        set({ features: next });
                      }}
                      rows={5}
                      placeholder={
                        "首页：城市切换、匹配推荐\n发现：多条件筛选与卡片列表"
                      }
                      className={`${inputCls} mt-2`}
                    />
                    <p className="mt-1 text-xs text-muted">功能点每行一条</p>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    set({
                      features: [
                        ...value.features,
                        { group: "", desc: "", items: [] },
                      ],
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
                {
                  key: "highlights",
                  label: "核心亮点",
                  ph: "完整业务闭环：浏览 → 申请 → 审核 → 交付",
                },
                {
                  key: "included",
                  label: "资料包含",
                  ph: "完整源码（前端 + 后端 + 数据库脚本）",
                },
                {
                  key: "topics",
                  label: "适用选题方向",
                  ph: "前后端分离的完整信息系统毕设",
                },
              ] as const
            ).map((s) => (
              <details
                key={s.key}
                className="rounded-lg border border-line bg-surface"
                open={expandState.open}
              >
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
                  {s.label}
                  <span className="ml-2 text-xs text-muted">
                    {value[s.key].filter((v) => v.trim()).length} 条
                  </span>
                </summary>
                <div className="border-t border-line p-3">
                  {s.key === "included" && (
                    <QuickChips
                      chips={QUICK_CHIPS.included ?? []}
                      selected={value.included}
                      onPick={(c) => appendChip("included", c)}
                    />
                  )}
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
            <details
              className="rounded-lg border border-line bg-surface"
              open={expandState.open}
            >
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
                {
                  key: "targetAudience",
                  label: "适用人群",
                  ph: "计算机相关专业毕业设计",
                },
                { key: "suitableFor", label: "适用专业", ph: "软件工程" },
                {
                  key: "deliverablesFormat",
                  label: "交付物形态",
                  ph: "完整源码",
                },
              ] as const
            ).map((s) => (
              <details
                key={s.key}
                className="rounded-lg border border-line bg-surface"
                open={expandState.open}
              >
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
                  {s.label}
                  <span className="ml-2 text-xs text-muted">
                    {(value[s.key] ?? []).filter((v) => v.trim()).length} 条
                  </span>
                </summary>
                <div className="border-t border-line p-3">
                  <QuickChips
                    chips={QUICK_CHIPS[s.key] ?? []}
                    selected={value[s.key] ?? []}
                    onPick={(c) => appendChip(s.key, c)}
                  />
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

            {/* 补充说明 */}
            <details
              className="rounded-lg border border-line bg-surface"
              open={expandState.open}
            >
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
                补充说明
                <span className="ml-2 text-xs text-muted">
                  {value.notes?.trim() ? "已填写" : "未填写"}
                </span>
              </summary>
              <div className="border-t border-line p-3">
                <textarea
                  value={value.notes ?? ""}
                  onChange={(e) => set({ notes: e.target.value })}
                  rows={4}
                  placeholder={
                    "测试账号：admin / 123456\n部署说明：先导入 sql/init.sql，再启动后端服务"
                  }
                  className={inputCls}
                />
                <p className="mt-1 text-xs text-muted">
                  公开展示在详情页底部（请勿填写网盘提取码等付费交付信息）
                </p>
              </div>
            </details>

            {/* 售前问答（Q&A） */}
            <details
              open={expandState.open}
              className="rounded-lg border border-line bg-surface"
            >
              <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs font-medium text-ink">
                <span>
                  💬 售前问答（Q&amp;A）
                  {(value.faqs?.length ?? 0) > 0 && (
                    <span className="ml-1.5 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      {value.faqs?.length} 条
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-muted">
                  解答买家高频疑问，减少重复咨询
                </span>
              </summary>
              <div className="space-y-3 border-t border-line p-3">
                {/* 快捷添加常见售前问答 */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted">快捷模板：</span>
                  {[
                    {
                      q: "支持 Windows 和 Mac（含 M 系列芯片）运行吗？",
                      a: "支持。源码为标准跨平台工程，Windows 与 macOS（Intel / Apple Silicon）均可正常导入运行。",
                    },
                    {
                      q: "包含完整的数据库 SQL 脚本和部署说明文档吗？",
                      a: "包含。交付包内附带初始化 SQL 脚本、环境版本说明及逐步启动教程，按步骤即可跑通。",
                    },
                    {
                      q: "是否支持二次开发，代码结构清晰吗？",
                      a: "完整无加密源码，前后端分层清晰、注释规范，适合毕业设计、课程作业或在此基础上扩展新模块。",
                    },
                    {
                      q: "下载后运行遇到环境报错怎么办？",
                      a: "可在「我的兑换」中提交售后反馈，或联系页面客服协助排查常见环境配置问题。",
                    },
                  ].map((preset) => {
                    const exists = (value.faqs ?? []).some(
                      (item) => item.q.trim() === preset.q
                    );
                    return (
                      <button
                        key={preset.q}
                        type="button"
                        disabled={exists}
                        onClick={() =>
                          set({ faqs: [...(value.faqs ?? []), preset] })
                        }
                        className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                          exists
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
                        }`}
                      >
                        {exists ? "✓ " : "+ "}
                        {preset.q.slice(0, 14)}…
                      </button>
                    );
                  })}
                </div>

                {(value.faqs ?? []).map((item, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded-lg border border-line bg-bg p-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-bold text-primary">
                        Q{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={item.q}
                        onChange={(e) => {
                          const next = [...(value.faqs ?? [])];
                          next[idx] = { ...next[idx], q: e.target.value };
                          set({ faqs: next });
                        }}
                        placeholder="输入买家常见疑问，例如：是否包含答辩 PPT？"
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = (value.faqs ?? []).filter(
                            (_, i) => i !== idx
                          );
                          set({ faqs: next.length ? next : undefined });
                        }}
                        className="shrink-0 rounded border border-line bg-surface px-2 py-1 text-[11px] text-red-600 hover:border-red-300 hover:bg-red-50"
                      >
                        删除
                      </button>
                    </div>
                    <textarea
                      value={item.a}
                      onChange={(e) => {
                        const next = [...(value.faqs ?? [])];
                        next[idx] = { ...next[idx], a: e.target.value };
                        set({ faqs: next });
                      }}
                      rows={2}
                      placeholder="输入清晰解答，支持换行..."
                      className={inputCls}
                    />
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    set({ faqs: [...(value.faqs ?? []), { q: "", a: "" }] })
                  }
                  className="rounded-lg border border-dashed border-line-strong px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary"
                >
                  + 添加一条售前问答
                </button>
              </div>
            </details>
          </div>
        </>
      )}

      {/* 模式二：JSON 编辑（支持粘贴 AI 生成结果） */}
      {mode === "json" && (
        <div className="mt-3 space-y-2.5">
          <p className="text-xs text-muted">
            可直接粘贴 AI 生成的 JSON（自动兼容 Markdown 代码块包裹与整条项目 JSON 的{" "}
            <code className="rounded bg-surface px-1 py-0.5">detail</code> 字段）。
          </p>
          <textarea
            value={jsonText}
            onChange={(e) => {
              setJsonText(e.target.value);
              setJsonDirty(true);
              setJsonError("");
              setJsonSuccess("");
            }}
            rows={16}
            spellCheck={false}
            placeholder='{"difficulty": "进阶", "techStack": [...]}'
            className={`${inputCls} font-mono text-xs leading-relaxed`}
          />
          {jsonDirty && !jsonError && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
              有未应用的 JSON 改动（点击下方按钮或切换视图时将自动尝试应用）
            </div>
          )}
          {jsonError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {jsonError}
            </div>
          )}
          {jsonSuccess && (
            <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
              {jsonSuccess}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={applyJson}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-primary-hover"
            >
              应用 JSON 到表单
            </button>
            <button
              type="button"
              onClick={copyCurrentJson}
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-primary hover:text-primary"
            >
              {jsonCopied ? "✓ 已复制" : "复制当前 JSON"}
            </button>
          </div>
        </div>
      )}

      {/* 模式三：实时预览 */}
      {mode === "preview" && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-5">
          {isEmptyDetail(normalizedPreview) ? (
            <div className="py-10 text-center text-sm text-muted">
              暂未填写任何详情内容，切换回「可视化编辑」或套用模板后即可实时预览效果。
            </div>
          ) : (
            <ProjectDetailSections detail={normalizedPreview} embedded />
          )}
        </div>
      )}
    </div>
  );
}

function QuickChips({
  chips,
  selected,
  onPick,
}: {
  chips: string[];
  selected: string[];
  onPick: (chip: string) => void;
}) {
  if (chips.length === 0) return null;
  const set = new Set(selected.map((s) => s.trim()));
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-muted">快捷添加：</span>
      {chips.map((c) => {
        const added = set.has(c);
        return (
          <button
            key={c}
            type="button"
            disabled={added}
            onClick={() => onPick(c)}
            className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
              added
                ? "border-success/30 bg-success/10 text-success"
                : "border-line bg-bg text-ink-soft hover:border-primary hover:text-primary"
            }`}
          >
            {added ? `✓ ${c}` : `+ ${c}`}
          </button>
        );
      })}
    </div>
  );
}
