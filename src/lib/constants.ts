// 纯常量（无任何 Node/数据库依赖，可安全用于客户端组件）

export const TECH_TAGS = [
  "全部",
  "SpringBoot",
  "Vue3",
  "小程序",
  "Python",
  "Go",
  "数据库",
  "前端",
  "人工智能",
  "微服务",
] as const;

export const SORT_OPTIONS = [
  { key: "latest", label: "最新发布" },
  { key: "hot", label: "最热" },
] as const;
