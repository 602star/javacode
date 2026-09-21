// 一次性验证脚本：走通「模板 -> 校验 -> 导入 -> 导出」全链路。
// 直接调用 lib 层，不需要启动 Next.js。
import fs from "node:fs";
import path from "node:path";

async function main() {
  const { validateProjectPackage } = await import("../src/lib/project-package");
  const { importProjectPackage } = await import("../src/lib/project-import");
  const { exportProjectPackage } = await import("../src/lib/project-export");

  const tplPath = path.join(process.cwd(), "public/templates/project-package-template.json");
  const tpl = JSON.parse(fs.readFileSync(tplPath, "utf-8"));

  console.log("=== 1) 模板校验 ===");
  const v1 = validateProjectPackage(tpl);
  console.log("ok:", v1.ok, "| issues:", v1.issues.length);
  if (!v1.ok) {
    console.log(JSON.stringify(v1.issues, null, 2));
    process.exit(1);
  }
  console.log("项目数:", v1.data.projects.length);
  console.log("分类:", v1.data.categories.map((c) => c.slug).join(", "));
  console.log("标签数:", v1.data.tags.length);
  const p0 = v1.data.projects[0];
  console.log("首个项目:", p0.title);
  console.log("  difficulty:", p0.detail?.difficulty);
  console.log("  targetAudience:", p0.detail?.targetAudience);
  console.log("  suitableFor:", p0.detail?.suitableFor);
  console.log("  deliverablesFormat:", p0.detail?.deliverablesFormat);
  console.log("  techStack:", p0.detail?.techStack?.length, "项");
  console.log("  features:", p0.detail?.features?.length, "组");

  console.log("\n=== 2) 脏数据容错 ===");
  const dirty = {
    schemaVersion: 1,
    categories: [{ slug: "featured", label: "精选" }],
    tags: ["SpringBoot"],
    projects: [
      { title: "" }, // 缺标题 -> error
      {
        title: "容错测试项目",
        category: "不存在的分类!!",
        cover: "javascript:alert(1)", // 危险协议 -> 丢弃
        gallery: ["/ok.png", { bad: 1 }, "not-a-path"],
        status: "weird", // 未知状态 -> 回落 published
        updatedAt: "2026/09/21", // 格式错 -> 忽略
        delivery: { file: "../etc/passwd", url: "ftp://x", expireDays: -5 },
        detail: {
          difficulty: "超级难", // 非法枚举 -> 忽略
          techStack: [{ label: "后端", value: "Spring Boot" }, { junk: 1 }],
          versions: ["JDK 17", "", null, { x: 1 }],
          targetAudience: ["毕设"],
        },
      },
    ],
  };
  const v2 = validateProjectPackage(dirty);
  console.log("ok:", v2.ok);
  for (const it of v2.issues) console.log(`  [${it.level}] ${it.path} — ${it.message}`);
  if (v2.ok) {
    const d = v2.data.projects[0];
    console.log("  -> 规范化后 category:", d.category);
    console.log("  -> cover:", d.cover, "| gallery:", JSON.stringify(d.gallery));
    console.log("  -> status:", d.status, "| updatedAt:", d.updatedAt);
    console.log("  -> delivery:", JSON.stringify(d.delivery));
    console.log("  -> difficulty:", d.detail?.difficulty);
    console.log("  -> versions:", JSON.stringify(d.detail?.versions));
    console.log("  -> targetAudience:", JSON.stringify(d.detail?.targetAudience));
  }

  console.log("\n=== 3) 结构非法直接拒绝 ===");
  for (const bad of [null, [], { projects: "x" }, { schemaVersion: 0, projects: [] }, { projects: [] }]) {
    const r = validateProjectPackage(bad);
    console.log("  ", JSON.stringify(bad), "-> ok:", r.ok, "|", r.issues[0]?.message);
  }

  console.log("\n=== 4) 真实导入（写库） ===");
  const before = exportProjectPackage().projects.length;
  console.log("导入前项目数:", before);

  const r = importProjectPackage(tpl);
  console.log("创建:", r.created, "| 失败:", r.failed);
  console.log("新增分类:", r.createdCategories);
  console.log("新增标签:", r.createdTags);

  const after = exportProjectPackage().projects.length;
  console.log("导入后项目数:", after, "| 净增:", after - before);

  console.log("\n=== 5) 重复导入（验证不冲突、每次都新建） ===");
  const r2 = importProjectPackage(tpl);
  console.log("第二次创建:", r2.created, "| 失败:", r2.failed, "| 错误:", r2.error ?? "无");
  console.log("导入后项目数:", exportProjectPackage().projects.length);

  console.log("\n=== 6) 导出往返校验 ===");
  const exported = exportProjectPackage();
  const revalidated = validateProjectPackage(exported);
  console.log("导出可再校验:", revalidated.ok, "| issues:", revalidated.issues.length);
  if (revalidated.ok) {
    // 按 sourceId 定位本次导入的项目：
    // 标题可能与线上已有项目（如种子项目）重名，按标题会找到错的那一个
    const newId = r.items[0]?.id;
    const ep = revalidated.data.projects.find((x) => x.sourceId === newId);
    console.log("往返后 difficulty:", ep?.detail?.difficulty);
    console.log("往返后 targetAudience:", JSON.stringify(ep?.detail?.targetAudience));
    console.log("往返后 suitableFor:", JSON.stringify(ep?.detail?.suitableFor));
    console.log(
      "往返后 deliverablesFormat:",
      JSON.stringify(ep?.detail?.deliverablesFormat)
    );
    console.log("往返后 techStack:", ep?.detail?.techStack?.length, "项");
  }
  console.log("导出是否含 views 字段:", JSON.stringify(exported).includes('"views"'));

  console.log("\n=== 7) 清理测试数据 ===");
  const { getDb } = await import("../src/lib/db");
  const db = getDb();
  // 只删本次导入生成的 id（用报告里的 id），绝不能按标题删——
  // 模板里的示例标题可能与线上已有项目重名
  const importedIds = [...r.items, ...r2.items]
    .filter((it) => it.ok && it.id)
    .map((it) => it.id as string);
  let removed = 0;
  for (const id of importedIds) {
    removed += db.prepare("DELETE FROM projects WHERE id = ?").run(id).changes;
  }
  console.log("已删除本次导入项目:", removed, "条");
  console.log("恢复后项目数:", exportProjectPackage().projects.length);
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});