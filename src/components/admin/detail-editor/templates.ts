import type { ProjectDetail } from "@/lib/detail";

// 多行文本 ↔ 字符串数组（保留空行，避免输入回车时被吞掉）
export const toText = (arr: string[]) => arr.join("\n");
export const toLines = (t: string) => t.split("\n");

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// 常用项快捷点选 Chip
export const QUICK_CHIPS: Partial<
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
export const DETAIL_TEMPLATES: Record<string, { label: string; detail: ProjectDetail }> = {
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

export function buildAiPrompt(title?: string, summary?: string): string {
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

export function stripMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const m = trimmed.match(/^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/i);
  return m ? m[1].trim() : trimmed;
}

