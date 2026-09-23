import Image from "next/image";
import type { ProjectCardData } from "@/lib/projects";

// 每个项目按 id 映射到一组协调的暖色渐变（静态类名，便于 Tailwind 识别）
const COVER_STYLES = [
  { bg: "from-[#fde7d8] via-[#fbd1bd] to-[#f6bfa0]", accent: "#e05c2a" },
  { bg: "from-[#e9e5f3] via-[#dcd3ec] to-[#c9badf]", accent: "#7c5fae" },
  { bg: "from-[#e0f0e7] via-[#cfe8d9] to-[#b2d9c4]", accent: "#2f9e63" },
  { bg: "from-[#e0f0f2] via-[#cfe7ea] to-[#b5d9dd]", accent: "#2b8a95" },
  { bg: "from-[#fdf1d8] via-[#fbe6bd] to-[#f6d79a]", accent: "#c98a1f" },
  { bg: "from-[#f8e3dd] via-[#f3d2c8] to-[#ecbcaa]", accent: "#c0563c" },
  { bg: "from-[#e7eef0] via-[#d7e3e7] to-[#c0d4d9]", accent: "#4f6d78" },
  { bg: "from-[#f4e9dd] via-[#eddbc8] to-[#e0c8ad]", accent: "#9a6b3f" },
];

// 按项目 id 固定映射到一组协调的暖色渐变（静态类名，便于 Tailwind 识别）。
// 注意：项目 id 不一定是纯数字（后台可用自定义 id），
// 因此必须对非数字 id 做稳定映射，否则 Number() 得到 NaN 会取到 undefined 而崩溃。
function styleIndex(id: string): number {
  const n = Number(id);
  if (Number.isFinite(n) && id.trim() !== "") {
    const i = Math.trunc(n) - 1;
    return ((i % COVER_STYLES.length) + COVER_STYLES.length) % COVER_STYLES.length;
  }

  // 非数字 id：字符串哈希 -> 稳定索引
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) % 100000;
  }
  return h % COVER_STYLES.length;
}

export default function ProjectCover({ project }: { project: ProjectCardData }) {
  const style = COVER_STYLES[styleIndex(String(project.id))] ?? COVER_STYLES[0];

  // 有真实封面图时优先使用。
  // 远程地址（后台可填任意 https 图床）不能用 next/image：
  // next.config 未登记 remotePatterns 时优化端点会返回 400
  // （"url" parameter is not allowed），页面直接裂图。故远程走原生 img。
  if (project.cover) {
    const isRemote = /^https?:\/\//i.test(project.cover);
    return (
      <div className="relative aspect-[16/10] w-full overflow-hidden">
        {isRemote ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={project.cover}
            alt={project.title}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <Image
            src={project.cover}
            alt={project.title}
            fill
            className="object-cover transition-transform duration-300 group-hover:scale-105"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative aspect-[16/10] w-full overflow-hidden bg-gradient-to-br ${style.bg}`}
    >
      {/* 装饰几何 */}
      <div className="absolute -right-6 -top-8 h-28 w-28 rounded-full border-2 border-white/50" />
      <div className="absolute -left-4 bottom-6 h-20 w-20 rounded-full bg-white/30" />
      <div className="absolute bottom-3 right-12 h-10 w-10 rotate-45 rounded-lg bg-white/20" />
      <div className="absolute left-1/3 top-6 h-3 w-3 rounded-full bg-white/40" />

      {/* 首字 */}
      <div
        className="absolute inset-0 flex items-center justify-center font-display text-6xl font-bold transition-transform duration-300 group-hover:scale-105"
        style={{ color: style.accent, opacity: 0.3 }}
      >
        {project.title.charAt(0)}
      </div>

      {/* 底部色条 */}
      <div
        className="absolute bottom-0 left-0 right-0 h-1.5"
        style={{ background: style.accent, opacity: 0.5 }}
      />
    </div>
  );
}