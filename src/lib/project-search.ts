// 项目搜索与技术栈/版本/基础设施自动画像提取（纯函数，服务端/客户端共用）

export type ProjectTechProfile = {
  javaVersions: string[]; // 如 ["JDK 8", "JDK 17", "JDK 21"]
  springBootVersions: string[]; // 如 ["Spring Boot 2", "Spring Boot 3"]
  infra: string[]; // 如 ["MySQL", "Redis", "Docker", "RabbitMQ"]
  searchText: string; // 从 techStack / versions / topics / suitableFor 提取的轻量检索串
};

export type TechExtractInput = {
  title?: string;
  summary?: string;
  tags?: string[];
  techStack?: Array<{ label?: string; value?: string }>;
  versions?: string[];
  topics?: string[];
  suitableFor?: string[];
};

const JAVA_VERSION_ORDER = ["JDK 8", "JDK 11", "JDK 17", "JDK 21"] as const;
const SB_VERSION_ORDER = [
  "Spring Boot 2",
  "Spring Boot 3",
  "Spring Boot 4",
] as const;

const INFRA_RULES: Array<{ name: string; re: RegExp }> = [
  { name: "MySQL", re: /\bmysql\b/i },
  { name: "PostgreSQL", re: /\b(?:postgresql|postgres|pgsql)\b/i },
  { name: "SQLite", re: /\bsqlite\b/i },
  { name: "MongoDB", re: /\bmongodb\b/i },
  { name: "Redis", re: /\bredis\b/i },
  { name: "RabbitMQ", re: /\brabbitmq\b/i },
  { name: "RocketMQ", re: /\brocketmq\b/i },
  { name: "Kafka", re: /\bkafka\b/i },
  { name: "Elasticsearch", re: /\belasticsearch\b/i },
  { name: "Docker", re: /\bdocker\b/i },
  { name: "Nginx", re: /\bnginx\b/i },
  { name: "MinIO", re: /\bminio\b/i },
  { name: "WebSocket", re: /\bwebsocket\b|\bsocket\.io\b/i },
  { name: "Netty", re: /\bnetty\b/i },
  { name: "Nacos", re: /\bnacos\b/i },
  { name: "Spring Cloud", re: /\bspring\s*[-]?\s*cloud\b/i },
  { name: "OSS", re: /(?:阿里云|aliyun)?\s*\boss\b|七牛/i },
];

export const INFRA_ORDER = INFRA_RULES.map((r) => r.name);

function canonicalJavaVersion(raw: string): string | null {
  if (raw === "1.8" || raw === "8") return "JDK 8";
  if (raw === "11") return "JDK 11";
  if (raw === "17") return "JDK 17";
  if (raw === "21") return "JDK 21";
  return null;
}

/**
 * 从项目已有字段（tags / techStack / versions / topics / suitableFor）自动提取：
 * - Java / JDK 版本
 * - Spring Boot 主版本
 * - 常用基础设施与中间件
 * - 轻量级检索文本（避免把整段大 detail 传给首页 RSC）
 */
export function extractTechProfile(input: TechExtractInput): ProjectTechProfile {
  const techParts: string[] = [];
  if (Array.isArray(input.tags)) {
    for (const t of input.tags) if (t) techParts.push(String(t));
  }
  if (Array.isArray(input.techStack)) {
    for (const item of input.techStack) {
      if (item?.label) techParts.push(String(item.label));
      if (item?.value) techParts.push(String(item.value));
    }
  }
  if (Array.isArray(input.versions)) {
    for (const v of input.versions) if (v) techParts.push(String(v));
  }

  const extraParts: string[] = [];
  if (Array.isArray(input.topics)) {
    for (const t of input.topics) if (t) extraParts.push(String(t));
  }
  if (Array.isArray(input.suitableFor)) {
    for (const s of input.suitableFor) if (s) extraParts.push(String(s));
  }

  // 版本与基础设施优先从技术栈/版本/标签/标题/简介中识别
  const detectPool = [
    input.title ?? "",
    input.summary ?? "",
    ...techParts,
  ].join(" ");

  // 1) Java / JDK 版本（兼容 "JDK 17 / 21"、"Java 8"、"JDK 1.8"）
  const javaSet = new Set<string>();
  const javaRe =
    /\b(?:jdk|java)\s*[-]?\s*(1\.8|8|11|17|21)(?:\s*[/、,，|]\s*(1\.8|8|11|17|21))?/gi;
  let jm: RegExpExecArray | null;
  while ((jm = javaRe.exec(detectPool)) !== null) {
    const v1 = canonicalJavaVersion(jm[1]);
    if (v1) javaSet.add(v1);
    if (jm[2]) {
      const v2 = canonicalJavaVersion(jm[2]);
      if (v2) javaSet.add(v2);
    }
  }
  const javaVersions = JAVA_VERSION_ORDER.filter((v) => javaSet.has(v));

  // 2) Spring Boot 主版本（兼容 "Spring Boot 3.2"、"SpringBoot 2.7"）
  const sbSet = new Set<string>();
  const sbRe = /spring\s*[-]?\s*boot\s*[-]?\s*(2|3|4)(?:\.\d+)?/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sbRe.exec(detectPool)) !== null) {
    sbSet.add(`Spring Boot ${sm[1]}`);
  }
  const springBootVersions = SB_VERSION_ORDER.filter((v) => sbSet.has(v));

  // 3) 基础设施 / 中间件
  const infra: string[] = [];
  for (const rule of INFRA_RULES) {
    if (rule.re.test(detectPool)) infra.push(rule.name);
  }

  // 4) 轻量检索文本（不含 title/summary，避免重复；限制长度防止异常数据撑大载荷）
  const searchText = [...techParts, ...extraParts]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);

  return {
    javaVersions,
    springBootVersions,
    infra,
    searchText,
  };
}

/** 压缩字符串用于容错匹配：小写 + 去除空白/连字符/下划线/点 */
export function compactText(s: string): string {
  return s.toLowerCase().replace(/[\s\-_.·/+]+/g, "");
}

// 常见开发者检索同义词表（键为 compact 后的词）
const SYNONYM_GROUPS: string[][] = [
  ["java8", "jdk8", "jdk18", "java18"],
  ["java11", "jdk11"],
  ["java17", "jdk17"],
  ["java21", "jdk21"],
  ["springboot2", "sb2"],
  ["springboot3", "sb3"],
  ["springboot4", "sb4"],
  ["springboot", "sb"],
  ["mybatisplus", "mp"],
  ["elasticsearch", "es"],
  ["postgresql", "postgres", "pgsql", "pg"],
  ["websocket", "ws", "socketio"],
  ["微信小程序", "小程序", "wechat", "weixin"],
  ["人工智能", "ai", "大模型", "llm"],
];

const SYNONYM_MAP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const term of group) {
    SYNONYM_MAP.set(term, group);
  }
}

/** 将单个查询词展开为同义词变体（均已 compact） */
export function expandQueryToken(rawToken: string): string[] {
  const c = compactText(rawToken);
  if (!c) return [];
  if (c === "mq") {
    return ["mq", "rabbitmq", "rocketmq", "kafka"];
  }
  const group = SYNONYM_MAP.get(c);
  return group ? group : [c];
}

export type SearchableProject = {
  title: string;
  summary: string;
  tags: string[];
  javaVersions?: string[];
  springBootVersions?: string[];
  infra?: string[];
  searchText?: string;
};

/**
 * 计算项目对搜索词的相关性得分：
 * - 支持空格/逗号分隔的多关键词 AND 匹配（如 "java17 springboot3 redis"）
 * - 支持同义词与格式归一化（"Spring Boot 3.2" ↔ "springboot3"、"JDK 1.8" ↔ "java8"）
 * - 返回 0 表示不匹配；> 0 表示匹配得分（标题 > 标签/版本/中间件 > 技术栈明细 > 简介）
 */
export function scoreProjectSearch(
  project: SearchableProject,
  rawQuery: string
): number {
  const tokens = rawQuery
    .trim()
    .split(/[\s,，+]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return 1;

  const titleC = compactText(project.title);
  const summaryC = compactText(project.summary);
  const badgeC = compactText(
    [
      ...project.tags,
      ...(project.javaVersions ?? []),
      ...(project.springBootVersions ?? []),
      ...(project.infra ?? []),
    ].join(" ")
  );
  const detailC = compactText(project.searchText ?? "");

  let totalScore = 0;
  for (const tok of tokens) {
    const variants = expandQueryToken(tok);
    let best = 0;
    for (const v of variants) {
      if (titleC.includes(v)) {
        best = Math.max(best, 10);
      } else if (badgeC.includes(v)) {
        best = Math.max(best, 7);
      } else if (detailC.includes(v)) {
        best = Math.max(best, 5);
      } else if (summaryC.includes(v)) {
        best = Math.max(best, 3);
      }
    }
    if (best === 0) return 0; // AND 语义：任一关键词未命中即过滤
    totalScore += best;
  }

  return totalScore;
}
