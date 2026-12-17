// 项目详情内容（结构化的长文案模块）
// 纯类型与工具函数，无 Node 依赖，客户端组件可安全引入。

export type TechStackItem = { label: string; value: string };

export type ProjectFaqItem = { q: string; a: string };

export type FeatureGroup = {
  group: string; // 分组名，如"微信小程序 · 领养人端"
  desc?: string; // 分组说明（可选）
  items: string[]; // 该分组下的功能点
};

// 难度等级：固定枚举，便于前台着色与筛选
export const DIFFICULTY_LEVELS = ["入门", "进阶", "高级"] as const;
export type Difficulty = (typeof DIFFICULTY_LEVELS)[number];

export type ProjectDetail = {
  techStack: TechStackItem[]; // 技术栈：标签 + 说明
  versions: string[]; // 软件版本
  features: FeatureGroup[]; // 功能模块（按端分组）
  highlights: string[]; // 核心亮点
  included: string[]; // 资料包含
  topics: string[]; // 适用选题方向
  // —— 决策辅助信息（面向买家选型，纯文本，AI 易生成）——
  // 全部可选：缺省时前台不渲染对应模块，也让手写 / AI 生成的 JSON 更宽容
  difficulty?: Difficulty; // 难度等级，仅取 DIFFICULTY_LEVELS 之一
  targetAudience?: string[]; // 适用人群，如「计算机专业毕设」
  suitableFor?: string[]; // 适用专业，如「软件工程」
  deliverablesFormat?: string[]; // 交付物形态，如「完整源码」「答辩 PPT」
  notes?: string; // 补充说明（如测试账号、部署提示、特别说明）
  faqs?: ProjectFaqItem[]; // 项目级售前问答（Q&A）
};

export const emptyDetail = (): ProjectDetail => ({
  techStack: [],
  versions: [],
  features: [],
  highlights: [],
  included: [],
  topics: [],
});

// 详情模块的定义（顺序即前台展示顺序）
export const DETAIL_SECTIONS = [
  { key: "techStack", title: "技术栈", hint: "标签 + 说明，如「后端 / Spring Boot 3.2」" },
  { key: "versions", title: "软件版本", hint: "每行一条，如「JDK 21」" },
  { key: "features", title: "功能模块", hint: "按端分组，如「微信小程序 · 用户端」" },
  { key: "highlights", title: "核心亮点", hint: "每行一条，前台自动编号" },
  { key: "included", title: "资料包含", hint: "每行一条，如「完整源码」" },
  { key: "topics", title: "适用选题方向", hint: "每行一条" },
  { key: "targetAudience", title: "适用人群", hint: "每行一条，如「计算机专业毕设」" },
  { key: "suitableFor", title: "适用专业", hint: "每行一条，如「软件工程」" },
  { key: "deliverablesFormat", title: "交付物形态", hint: "每行一条，如「答辩 PPT」" },
  { key: "notes", title: "补充说明", hint: "自由多行文本，如测试账号、部署提示" },
  { key: "faqs", title: "售前问答（Q&A）", hint: "解答买家高频疑问，如运行环境、文档资料等" },
] as const;

export type DetailSectionKey = (typeof DETAIL_SECTIONS)[number]["key"];

const str = (v: unknown): string => (typeof v === "string" ? v : String(v ?? ""));

// 字符串数组：丢弃对象/数组与空白项，数字等基本类型转字符串
function strArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (item === null || item === undefined) continue;
    if (typeof item === "object") continue; // 对象/数组没有合理文本表示，丢弃
    const s = str(item).trim();
    if (s !== "") out.push(s);
  }
  return out;
}

function toTechStack(v: unknown): TechStackItem[] {
  if (!Array.isArray(v)) return [];
  const out: TechStackItem[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const label = str(o.label).trim();
    const value = str(o.value).trim();
    if (!label && !value) continue;
    out.push({ label, value });
  }
  return out;
}

function toFeatures(v: unknown): FeatureGroup[] {
  if (!Array.isArray(v)) return [];
  const out: FeatureGroup[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const group = str(o.group).trim();
    const desc = str(o.desc).trim();
    const items = strArray(o.items);
    if (!group && !desc && items.length === 0) continue;
    out.push({ group, desc: desc || undefined, items });
  }
  return out;
}

function toFaqs(v: unknown): ProjectFaqItem[] {
  if (!Array.isArray(v)) return [];
  const out: ProjectFaqItem[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const q = str(o.q ?? o.question).trim().slice(0, 200);
    const a = str(o.a ?? o.answer).trim().slice(0, 1000);
    if (!q && !a) continue;
    out.push({ q, a });
    if (out.length >= 20) break;
  }
  return out;
}

// 容错解析：任何异常输入都退化为空结构，绝不抛错
export function normalizeDetail(raw: unknown): ProjectDetail {
  let input: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return emptyDetail();
    try {
      input = JSON.parse(raw);
    } catch {
      return emptyDetail();
    }
  }
  if (!input || typeof input !== "object") return emptyDetail();
  const o = input as Record<string, unknown>;

  const targetAudience = strArray(o.targetAudience);
  const suitableFor = strArray(o.suitableFor);
  const deliverablesFormat = strArray(o.deliverablesFormat);
  const notesRaw =
    typeof o.notes === "string" ? o.notes.trim().slice(0, 5000) : "";
  const faqs = toFaqs(o.faqs);

  return {
    techStack: toTechStack(o.techStack),
    versions: strArray(o.versions),
    features: toFeatures(o.features),
    highlights: strArray(o.highlights),
    included: strArray(o.included),
    topics: strArray(o.topics),
    difficulty: toDifficulty(o.difficulty),
    // 空数组存 undefined，避免库里堆一批空字段
    targetAudience: targetAudience.length ? targetAudience : undefined,
    suitableFor: suitableFor.length ? suitableFor : undefined,
    deliverablesFormat: deliverablesFormat.length ? deliverablesFormat : undefined,
    notes: notesRaw || undefined,
    faqs: faqs.length ? faqs : undefined,
  };
}

// 难度容错：仅接受枚举值，其他一律丢弃（不报错）
export function toDifficulty(v: unknown): Difficulty | undefined {
  const s = typeof v === "string" ? v.trim() : "";
  return (DIFFICULTY_LEVELS as readonly string[]).includes(s)
    ? (s as Difficulty)
    : undefined;
}

export function isEmptyDetail(d: ProjectDetail): boolean {
  return (
    d.techStack.length === 0 &&
    d.versions.length === 0 &&
    d.features.length === 0 &&
    d.highlights.length === 0 &&
    d.included.length === 0 &&
    d.topics.length === 0 &&
    !d.difficulty &&
    (d.targetAudience?.length ?? 0) === 0 &&
    (d.suitableFor?.length ?? 0) === 0 &&
    (d.deliverablesFormat?.length ?? 0) === 0 &&
    !(d.notes && d.notes.trim()) &&
    (d.faqs?.length ?? 0) === 0
  );
}

// 存库用：空结构存 NULL，避免库里堆一堆无意义的空 JSON
export function detailToColumn(raw: unknown): string | null {
  const d = normalizeDetail(raw);
  return isEmptyDetail(d) ? null : JSON.stringify(d);
}
