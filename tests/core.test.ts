import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

// 使用独立临时目录，确保测试不污染本地 data/app.db
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codenice-test-"));
process.env.APP_DATA_DIR = tmpDir;
process.env.ADMIN_SESSION_SECRET = "test-secret-key-for-unit-tests-only-123456";

// 动态导入以保证 APP_DATA_DIR 在模块初始化前生效
const { getDb } = await import("../src/lib/db");
const { getObsDb } = await import("../src/lib/obs-db");
const {
  createGrant,
  checkGrantState,
  tryConsumeDownload,
  releaseDownload,
  tryConsumeItemDownload,
  resetGrantDownloadCount,
  revokeGrant,
  restoreGrant,
  claimGrantsFromCookies,
  claimGrantsByEmail,
  claimGrantByCode,
  findGrantById,
  listGrantsByUser,
} = await import("../src/lib/grants");
const { listFaqs } = await import("../src/lib/faqs");
const { renderEmailHtml } = await import("../src/lib/mailer");
const { exportProjectPackage } = await import("../src/lib/project-export");
const { getDeliveryPreviewSummary } = await import("../src/lib/projects");
const {
  isIpBlocked,
  invalidateIpBlacklistCache,
  acquireDownloadSlot,
  releaseDownloadSlot,
} = await import("../src/lib/ip-block");
const {
  getProjectById,
  getProjectByIdAnyStatus,
  getProjectForDelivery,
  getProjectForDeliveryAnyStatus,
} = await import("../src/lib/projects");
const { normalizeDetail, isEmptyDetail, detailToColumn } = await import(
  "../src/lib/detail"
);
const { normalizeVideoInput, parseVideoSource } = await import(
  "../src/lib/video"
);
const { extractTechProfile, scoreProjectSearch } = await import(
  "../src/lib/project-search"
);
const { normalizeDeliveryFiles, normalizeDeliveryLinks } = await import(
  "../src/lib/delivery"
);
const {
  createUser,
  verifyUserLogin,
  changeUserPassword,
  createPasswordResetToken,
  consumePasswordResetToken,
  getUserById,
} = await import("../src/lib/users");
const { parseProjectInput } = await import("../src/lib/project-input");
const { validateProjectPackage } = await import("../src/lib/project-package");
const { importProjectPackage } = await import("../src/lib/project-import");
const {
  toggleFavorite,
  isProjectFavorited,
  listFavoriteProjects,
} = await import("../src/lib/favorites");
const { escapeCsvCell, buildCsv } = await import("../src/lib/csv");
const { evaluateAllAlertRules } = await import("../src/lib/observability/alerts");

after(() => {
  try {
    getDb().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("交付凭证与原子限次", () => {
  it("原子限次下载不超发，且支持回滚、撤销与恢复", () => {
    const db = getDb();
    const project = db
      .prepare("SELECT id FROM projects LIMIT 1")
      .get() as { id: string };
    assert.ok(project?.id, "种子数据应包含至少一个项目");

    const grant = createGrant({
      projectId: project.id,
      maxDownloads: 2,
      expireDays: 7,
      source: "redeem",
    });
    assert.ok(grant, "应成功创建凭证");
    assert.equal(checkGrantState(grant).ok, true);

    // 连续占坑 3 次，最多成功 2 次
    assert.equal(tryConsumeDownload(grant), true);
    assert.equal(tryConsumeDownload(grant), true);
    assert.equal(tryConsumeDownload(grant), false);

    const exhausted = findGrantById(grant.id)!;
    assert.equal(exhausted.download_count, 2);
    const st = checkGrantState(exhausted);
    assert.equal(st.ok, false);
    if (!st.ok) assert.equal(st.reason, "exceeded");

    // 回滚一次后可再次占用
    releaseDownload(exhausted);
    assert.equal(tryConsumeDownload(grant), true);

    // 撤销后不可占用，恢复后重置次数可再次占用
    assert.equal(revokeGrant(grant.id), true);
    assert.equal(tryConsumeDownload(grant), false);
    assert.equal(restoreGrant(grant.id), true);
    assert.equal(tryConsumeDownload(grant), true);
  });

  it("访客兑换凭证可通过 Cookie 或兑换码认领到账号，且不可重复认领他人凭证", () => {
    const db = getDb();
    const project = db
      .prepare("SELECT id FROM projects LIMIT 1")
      .get() as { id: string };

    const u1 = createUser("alice@example.com", "secret123", "Alice");
    const u2 = createUser("bob@example.com", "secret123", "Bob");
    assert.equal(u1.ok, true);
    assert.equal(u2.ok, true);
    if (!u1.ok || !u2.ok) return;

    const gCookie = createGrant({
      projectId: project.id,
      userId: null,
      code: "CN-COOKIE-0001",
    })!;
    const claimedCount = claimGrantsFromCookies(u1.user.id, [
      { name: `grant_${project.id}`, value: gCookie.token },
    ]);
    assert.equal(claimedCount, 1);
    assert.equal(findGrantById(gCookie.id)?.user_id, u1.user.id);

    // Bob 尝试用同一 Cookie 认领不应抢走
    assert.equal(
      claimGrantsFromCookies(u2.user.id, [
        { name: `grant_${project.id}`, value: gCookie.token },
      ]),
      0
    );

    // 通过兑换码认领未绑定凭证
    const gCode = createGrant({
      projectId: project.id,
      userId: null,
      code: "CN-CLAIM-9999",
    })!;
    const r1 = claimGrantByCode(u1.user.id, "cn-claim-9999");
    assert.equal(r1.ok, true);
    assert.equal(findGrantById(gCode.id)?.user_id, u1.user.id);

    // Bob 不能认领已绑定给 Alice 的兑换码
    const r2 = claimGrantByCode(u2.user.id, "CN-CLAIM-9999");
    assert.equal(r2.ok, false);
  });
});

describe("用户改密与一次性密码重置", () => {
  it("改密与重置密码会递增 token_version 且令牌只能使用一次", () => {
    const created = createUser("reset@example.com", "initpass1", "Tester");
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const uid = created.user.id;
    assert.equal(getUserById(uid)?.token_version, 0);

    const chg = changeUserPassword(uid, "initpass1", "newpass2");
    assert.equal(chg.ok, true);
    assert.equal(getUserById(uid)?.token_version, 1);
    assert.equal(verifyUserLogin("reset@example.com", "initpass1"), null);
    assert.ok(verifyUserLogin("reset@example.com", "newpass2"));

    const { token } = createPasswordResetToken(uid, 30);
    const rst = consumePasswordResetToken(token, "finalpass3");
    assert.equal(rst.ok, true);
    assert.equal(getUserById(uid)?.token_version, 2);
    assert.ok(verifyUserLogin("reset@example.com", "finalpass3"));

    // 同一令牌不可二次使用
    const replay = consumePasswordResetToken(token, "anotherpass4");
    assert.equal(replay.ok, false);
  });
});

describe("项目输入清洗与 JSON 导入校验", () => {
  it("过滤危险 URL 与越权交付路径，并规范化 sortOrder", () => {
    const parsed = parseProjectInput({
      title: "安全测试项目",
      demoUrl: "javascript:alert(1)",
      deliveryUrl: "ftp://example.com/file.zip",
      deliveryFile: "../etc/passwd",
      sortOrder: 88,
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.data.demoUrl, null);
    assert.equal(parsed.data.deliveryUrl, null);
    assert.equal(parsed.data.deliveryFile, null);
    assert.equal(parsed.data.sortOrder, 88);
  });

  it("JSON 包校验能识别缺标题错误并容错导入合法项", () => {
    const res = validateProjectPackage({
      schemaVersion: 1,
      categories: [{ slug: "featured", label: "精选" }],
      tags: ["SpringBoot"],
      projects: [
        { title: "" },
        {
          title: "导入测试项目",
          summary: "用于自动化测试",
          category: "featured",
          tags: ["SpringBoot"],
          demoUrl: "javascript:void(0)",
          detail: { difficulty: "进阶", highlights: ["自动化验证"] },
        },
      ],
    });
    assert.equal(res.ok, true);
    assert.ok(res.issues.some((i) => i.level === "error"));
    assert.ok(res.issues.some((i) => i.level === "warning"));

    const report = importProjectPackage({
      schemaVersion: 1,
      categories: [{ slug: "featured", label: "精选" }],
      tags: ["SpringBoot"],
      projects: [
        { title: "" },
        {
          title: "合法导入项目",
          summary: "自动化测试通过",
          category: "featured",
          tags: ["SpringBoot"],
        },
      ],
    });
    assert.equal(report.created, 1);
    assert.ok(report.issues.some((i) => i.level === "error"));
  });
});

describe("项目收藏、CSV 安全转义与异常下载风控告警", () => {
  it("支持收藏与取消收藏项目，并列出收藏列表", () => {
    const db = getDb();
    const project = db
      .prepare("SELECT id FROM projects WHERE status = 'published' LIMIT 1")
      .get() as { id: string };
    const u = createUser("fav@example.com", "secret123", "FavUser");
    assert.equal(u.ok, true);
    if (!u.ok) return;

    assert.equal(isProjectFavorited(u.user.id, project.id), false);
    const t1 = toggleFavorite(u.user.id, project.id);
    assert.equal(t1.favorited, true);
    assert.equal(isProjectFavorited(u.user.id, project.id), true);
    assert.equal(listFavoriteProjects(u.user.id).length, 1);

    const t2 = toggleFavorite(u.user.id, project.id);
    assert.equal(t2.favorited, false);
    assert.equal(listFavoriteProjects(u.user.id).length, 0);
  });

  it("CSV 转义防御公式注入并正确处理引号与换行", () => {
    assert.equal(escapeCsvCell("=cmd|' /C calc'!A0"), "'=cmd|' /C calc'!A0");
    assert.equal(escapeCsvCell("+123"), "'+123");
    assert.equal(escapeCsvCell('a,"b"\nc'), '"a,""b""\nc"');
    const csv = buildCsv(["列1", "列2"], [["普通", "=SUM(A1)"]]);
    assert.ok(csv.startsWith("\uFEFF列1,列2\r\n普通,'=SUM(A1)"));
  });

  it("单凭证 1 小时内出现 3 个不同 IP 下载时触发多 IP 风控告警", async () => {
    const db = getDb();
    const project = db
      .prepare("SELECT id FROM projects LIMIT 1")
      .get() as { id: string };
    const grant = createGrant({ projectId: project.id, source: "manual" })!;

    const ins = db.prepare(
      "INSERT INTO download_logs (grant_id, project_id, ip, result) VALUES (?, ?, ?, 'success')"
    );
    ins.run(grant.id, project.id, "203.0.113.1");
    ins.run(grant.id, project.id, "203.0.113.2");
    ins.run(grant.id, project.id, "203.0.113.3");

    await evaluateAllAlertRules();
    const evt = getObsDb()
      .prepare(
        "SELECT status, last_value FROM obs_alert_events WHERE rule_key = 'grant_multi_ip_download' ORDER BY id DESC LIMIT 1"
      )
      .get() as { status: string; last_value: number } | undefined;
    assert.ok(evt, "应生成 grant_multi_ip_download 告警事件");
    assert.equal(evt.status, "firing");
    assert.ok(evt.last_value >= 3);
  });
});

describe("项目上架/下架数据隔离与已购用户售后保障", () => {
  it("下架项目前台不可见，但已购用户凭证仍保留提取码与交付说明，且管理员可预览", () => {
    const db = getDb();
    const id = "shelf-test-project";
    db.prepare(
      `INSERT INTO projects
        (id, title, summary, tags, category, views, status, updated_at,
         delivery_url, delivery_code, delivery_note)
       VALUES (?, '上下架测试项目', '简介', '[]', 'featured', 0, 'published', '2026-01-01',
               'https://pan.example.com/s/test', 'ab12', '解压密码 8888')`
    ).run(id);

    const u = createUser("buyer@example.com", "secret123", "Buyer");
    assert.equal(u.ok, true);
    if (!u.ok) return;

    const grant = createGrant({
      projectId: id,
      userId: u.user.id,
      code: "CN-SHELF-0001",
    });
    assert.ok(grant);

    // 上架状态：前台可见
    assert.ok(getProjectById(id));
    assert.ok(getProjectForDelivery(id));

    // 下架：仅改 status 为 draft
    db.prepare("UPDATE projects SET status = 'draft' WHERE id = ?").run(id);

    // 前台公开投影与仅已发布交付投影不可见
    assert.equal(getProjectById(id), undefined);
    assert.equal(getProjectForDelivery(id), undefined);

    // 管理员预览与内部交付投影可读取，且 status 为 draft
    const preview = getProjectByIdAnyStatus(id);
    assert.equal(preview?.status, "draft");
    const deliv = getProjectForDeliveryAnyStatus(id);
    assert.equal(deliv?.status, "draft");
    assert.equal(deliv?.deliveryCode, "ab12");
    assert.equal(deliv?.deliveryNote, "解压密码 8888");

    // 已购用户在「我的兑换」列表仍能看到项目状态、提取码与交付说明
    const grants = listGrantsByUser(u.user.id);
    const mine = grants.find((g) => g.project_id === id);
    assert.ok(mine);
    assert.equal(mine.project_status, "draft");
    assert.equal(mine.project_delivery_code, "ab12");
    assert.equal(mine.project_delivery_note, "解压密码 8888");
  });

  it("项目详情支持补充说明 notes，并正确判空与序列化", () => {
    const empty = normalizeDetail({ notes: "   " });
    assert.equal(empty.notes, undefined);
    assert.equal(isEmptyDetail(empty), true);
    assert.equal(detailToColumn({ notes: "  " }), null);

    const withNotes = normalizeDetail({
      notes: "  测试账号：admin / 123456\n启动前请导入 init.sql  ",
    });
    assert.equal(
      withNotes.notes,
      "测试账号：admin / 123456\n启动前请导入 init.sql"
    );
    assert.equal(isEmptyDetail(withNotes), false);
    const col = detailToColumn(withNotes);
    assert.ok(col && col.includes("admin / 123456"));
  });

  it("视频地址解析兼容 B 站完整链接、BV/av 号与直链 MP4，并拦截危险协议", () => {
    assert.equal(
      normalizeVideoInput(
        "https://www.bilibili.com/video/BV1xx411c7mD/?p=2&spm_id_from=333.999"
      ),
      "BV1xx411c7mD"
    );
    assert.equal(normalizeVideoInput("av170001"), "av170001");
    assert.equal(
      normalizeVideoInput("https://cdn.example.com/demos/pet.mp4"),
      "https://cdn.example.com/demos/pet.mp4"
    );
    assert.equal(normalizeVideoInput("javascript:alert(1)"), null);
    assert.equal(normalizeVideoInput("随便写的无效文本"), null);

    const bili = parseVideoSource("https://www.bilibili.com/video/BV1xx411c7mD");
    assert.equal(bili?.kind, "bilibili");
    if (bili?.kind === "bilibili") {
      assert.equal(bili.id, "BV1xx411c7mD");
      assert.ok(bili.embedUrl.includes("bvid=BV1xx411c7mD"));
    }

    const mp4 = parseVideoSource("https://cdn.example.com/demo.mp4");
    assert.equal(mp4?.kind, "direct");
    if (mp4?.kind === "direct") {
      assert.equal(mp4.url, "https://cdn.example.com/demo.mp4");
    }
  });

  it("自动提取 JDK/SpringBoot 版本与基础设施，并支持多词与同义词相关性检索", () => {
    const profile = extractTechProfile({
      title: "校园二手交易平台",
      summary: "前后端分离实战项目",
      tags: ["SpringBoot", "Vue3"],
      techStack: [
        { label: "后端", value: "Spring Boot 3.2、MyBatis-Plus、JWT" },
        { label: "中间件", value: "MySQL 8.0、Redis 7、RabbitMQ、Docker" },
      ],
      versions: ["JDK 17 / 21", "Node.js 18+"],
    });
    assert.deepEqual(profile.javaVersions, ["JDK 17", "JDK 21"]);
    assert.deepEqual(profile.springBootVersions, ["Spring Boot 3"]);
    assert.deepEqual(profile.infra, ["MySQL", "Redis", "RabbitMQ", "Docker"]);

    // 兼容 Java 8 / JDK 1.8
    const p8 = extractTechProfile({
      versions: ["JDK 1.8", "MySQL 5.7"],
      techStack: [{ label: "后端", value: "Spring Boot 2.7" }],
    });
    assert.deepEqual(p8.javaVersions, ["JDK 8"]);
    assert.deepEqual(p8.springBootVersions, ["Spring Boot 2"]);

    const searchable = {
      title: "校园二手交易平台",
      summary: "前后端分离实战项目",
      tags: ["SpringBoot", "Vue3"],
      ...profile,
    };

    // 多词 AND + 同义词（java17 ↔ jdk17, sb3 ↔ springboot3, mp ↔ mybatis-plus, mq ↔ rabbitmq）
    assert.ok(scoreProjectSearch(searchable, "java17 sb3 redis") > 0);
    assert.ok(scoreProjectSearch(searchable, "mp mq docker") > 0);
    // 任一关键词未命中则不匹配
    assert.equal(scoreProjectSearch(searchable, "java8 springboot3"), 0);

    // 标题命中得分高于简介命中
    const titleHit = scoreProjectSearch(searchable, "二手");
    const summaryHit = scoreProjectSearch(searchable, "前后端分离");
    assert.ok(titleHit > summaryHit);
  });

  it("多渠道交付支持多站内文件与多外链共存，过滤非法路径/协议并兼容旧字段", () => {
    const files = normalizeDeliveryFiles(
      [
        { label: "源码包", path: "delivery/p1/code.zip", size: 1024 },
        { label: "通用文档", path: "delivery/shared/guide.pdf", size: 2048 },
        { label: "越权路径", path: "delivery/../secret.txt" },
        { label: "重复项", path: "delivery/p1/code.zip" },
      ],
      null
    );
    assert.equal(files.length, 2);
    assert.equal(files[0].path, "delivery/p1/code.zip");
    assert.equal(files[1].path, "delivery/shared/guide.pdf");

    // 兼容旧单文件字段
    const legacyFiles = normalizeDeliveryFiles(null, "delivery/old/pkg.zip");
    assert.equal(legacyFiles.length, 1);
    assert.equal(legacyFiles[0].label, "pkg.zip");

    const links = normalizeDeliveryLinks(
      [
        { label: "", url: "https://pan.baidu.com/s/aaa", code: "ab12" },
        { label: "夸克备用", url: "https://pan.quark.cn/s/bbb", code: "cd34" },
        { label: "危险链接", url: "javascript:alert(1)" },
      ],
      null,
      null
    );
    assert.equal(links.length, 2);
    assert.equal(links[0].label, "百度网盘");
    assert.equal(links[1].code, "cd34");

    // parseProjectInput 镜像写回旧列以保持兼容
    const parsed = parseProjectInput({
      title: "多渠道测试",
      deliveryFiles: files,
      deliveryLinks: links,
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.data.deliveryFile, "delivery/p1/code.zip");
      assert.equal(parsed.data.deliveryUrl, "https://pan.baidu.com/s/aaa");
      assert.equal(parsed.data.deliveryCode, "ab12");
      assert.ok(parsed.data.deliveryFiles?.includes("delivery/shared/guide.pdf"));
      assert.ok(parsed.data.deliveryLinks?.includes("pan.quark.cn"));
    }
  });

  it("多文件独立计次：单文件耗尽不影响同凭证下其他文件，且重置次数同步清零", () => {
    const grant = createGrant({
      projectId: "1",
      maxDownloads: 2,
      source: "redeem",
    })!;
    assert.equal(tryConsumeItemDownload(grant, "file:delivery/p1/a.zip").ok, true);
    assert.equal(tryConsumeItemDownload(grant, "file:delivery/p1/a.zip").ok, true);
    const blocked = tryConsumeItemDownload(grant, "file:delivery/p1/a.zip");
    assert.equal(blocked.ok, false);

    // 同一凭证下的第二个文件仍然拥有独立 2 次额度
    assert.equal(tryConsumeItemDownload(grant, "file:delivery/p1/b.pdf").ok, true);

    // 重置次数后第一个文件恢复可下载
    assert.equal(resetGrantDownloadCount(grant.id), true);
    assert.equal(tryConsumeItemDownload(grant, "file:delivery/p1/a.zip").ok, true);
  });

  it("按邮箱自动归集历史未绑定凭证、FAQ 自动初始化与 HTML 邮件渲染", () => {
    const g = createGrant({
      projectId: "1",
      email: "ClaimMe@Example.com",
      priceSnapshot: 99,
      source: "redeem",
    })!;
    assert.equal(g.user_id, null);

    const u = createUser("claimme@example.com", "secret123", "ClaimUser");
    assert.equal(u.ok, true);
    if (!u.ok) return;

    const claimed = claimGrantsByEmail(u.user.id, u.user.email);
    assert.equal(claimed, 1);
    assert.equal(findGrantById(g.id)?.user_id, u.user.id);

    const faqs = listFaqs(true);
    assert.ok(faqs.length >= 5);

    const html = renderEmailHtml(
      "兑换成功测试",
      "下载地址：https://example.com/dl\n提取码：ab12"
    );
    assert.ok(html.includes('href="https://example.com/dl"'));
    assert.ok(html.includes(">ab12</code>"));
  });

  it("JSON 导入导出支持多文件、多外链、购买链接与排序权重往返零丢失，且未解锁预览脱敏", () => {
    const imported = importProjectPackage({
      schemaVersion: 1,
      categories: [{ slug: "featured", label: "精选" }],
      tags: ["SpringBoot"],
      projects: [
        {
          title: "往返测试项目",
          summary: "验证多渠道交付与购买链接往返",
          category: "featured",
          tags: ["SpringBoot"],
          sortOrder: 88,
          purchaseUrl: "https://shop.example.com/item/1",
          delivery: {
            files: [
              { label: "核心源码", path: "delivery/rt/src.zip", size: 2048 },
              { label: "通用手册", path: "delivery/shared/manual.pdf", size: 1024 },
            ],
            links: [
              { label: "百度网盘", url: "https://pan.baidu.com/s/rt1", code: "x9y8" },
              { label: "夸克网盘", url: "https://pan.quark.cn/s/rt2" },
            ],
            note: "含部署文档",
          },
        },
      ],
    });
    assert.equal(imported.ok, true);
    const createdId = imported.items[0]?.id;
    assert.ok(createdId);

    const exported = exportProjectPackage({ ids: [createdId] });
    assert.equal(exported.projects.length, 1);
    const item = exported.projects[0];
    assert.equal(item.purchaseUrl, "https://shop.example.com/item/1");
    assert.equal(item.sortOrder, 88);
    assert.equal(item.delivery?.files?.length, 2);
    assert.equal(item.delivery?.links?.length, 2);

    // 未解锁预览只含文件名/大小/网盘名，不含真实路径或链接
    const preview = getDeliveryPreviewSummary(createdId);
    assert.equal(preview.files.length, 2);
    assert.equal(preview.files[0].label, "核心源码");
    assert.equal(preview.linkLabels.length, 2);
    assert.equal("path" in preview.files[0], false);
  });

  it("IP 黑名单与单 IP 并发下载槽位保护生效", () => {
    const db = getDb();
    assert.equal(isIpBlocked("198.51.100.99"), false);
    db.prepare("INSERT INTO ip_blacklist (ip, reason) VALUES (?, ?)").run(
      "198.51.100.99",
      "测试拉黑"
    );
    invalidateIpBlacklistCache();
    assert.equal(isIpBlocked("198.51.100.99"), true);

    const ip = "198.51.100.77";
    assert.equal(acquireDownloadSlot(ip), true);
    assert.equal(acquireDownloadSlot(ip), true);
    assert.equal(acquireDownloadSlot(ip), true);
    assert.equal(acquireDownloadSlot(ip), true);
    assert.equal(acquireDownloadSlot(ip), false); // 第 5 并发被拦
    releaseDownloadSlot(ip);
    assert.equal(acquireDownloadSlot(ip), true);
    for (let i = 0; i < 4; i++) releaseDownloadSlot(ip);
  });
});

it("内部编码和备注仅后台可见，旧客户端保存时保留，支持显式清空", async () => {
  const { createProject, updateProject, listAdminProjects } = await import("../src/lib/projects-repo");
  const id = "private-fields-test";
  const parse = (fields: Record<string, string>) => {
    const result = parseProjectInput({ title: "测试项目", status: "published", ...fields });
    assert.ok(result.ok);
    return result.data;
  };
  const read = () => {
    const project = listAdminProjects(false).projects.find((p) => p.id === id);
    assert.ok(project);
    return project;
  };
  assert.ok(createProject(id, parse({ internalCode: " SKU-PRIVATE ", adminNote: "原始备注" })));
  assert.equal(read().internal_code, "SKU-PRIVATE");
  assert.equal(read().admin_note, "原始备注");
  updateProject(id, parse({ adminNote: "内部版本记录" }));
  updateProject(id, parse({}));
  assert.equal(read().internal_code, "SKU-PRIVATE");
  assert.equal(read().admin_note, "内部版本记录");
  for (const value of [getProjectById(id), getProjectForDelivery(id), exportProjectPackage({ ids: [id] })]) {
    assert.ok(value);
    assert.doesNotMatch(JSON.stringify(value), /SKU-PRIVATE|内部版本记录|internal_code|admin_note|internalCode|adminNote/);
  }
  updateProject(id, parse({ internalCode: "", adminNote: "" }));
  assert.equal(read().internal_code, "");
  assert.equal(read().admin_note, "");
});

it("区分草稿、定时、上下架和回收站，保留实际上架时间", async () => {
  const repo = await import("../src/lib/projects-repo");
  const id = "listing-history-test";
  const parsed = parseProjectInput({ title: "定时项目", status: "draft" });
  assert.ok(parsed.ok);
  assert.ok(repo.createProject(id, parsed.data));
  const read = () => repo.listAdminProjects(false).projects.find((p) => p.id === id)!;
  assert.equal(read().listing_state, "draft");
  repo.bulkUpdatePublishAt([id], "2099-12-01 10:00:00");
  assert.equal(read().listing_state, "scheduled");
  assert.equal(getProjectById(id), undefined);
  repo.setProjectStatus(id, "draft");
  assert.equal(read().listing_state, "draft");
  assert.equal(read().last_unlisted_at, null);
  repo.bulkUpdateStatus([id], "published");
  assert.equal(read().listing_state, "published");
  assert.ok(read().listed_at);
  assert.ok(getProjectById(id));
  repo.bulkUpdateStatus([id], "draft");
  assert.equal(read().listing_state, "offline");
  assert.ok(read().last_unlisted_at);
  repo.bulkUpdatePublishAt([id], "2099-12-01 10:00:00");
  repo.updateProject(id, { ...parsed.data, status: "published" });
  assert.equal(read().listing_state, "scheduled");
  // 将计划调至过去，模拟到点生效。
  const time = "2023-12-01 10:00:00";
  getDb().prepare("UPDATE projects SET publish_at = ? WHERE id = ?").run(time, id);
  assert.equal(read().listed_at, time);
  assert.ok(getProjectById(id));
  repo.trashProject(id);
  repo.restoreProject(id);
  assert.equal(read().listing_state, "offline");
  assert.equal(read().listed_at, time);
  repo.setProjectStatus(id, "published");
  assert.notEqual(read().listed_at, time);
});

it("内部记录不进入公开日志，版本间隔只取最近两次发版", async () => {
  const repo = await import("../src/lib/projects-repo");
  const id = "version-history-test";
  const parsed = parseProjectInput({ title: "版本项目", status: "published" });
  assert.ok(parsed.ok);
  assert.ok(repo.createProject(id, parsed.data));
  const read = () => repo.listAdminProjects(false).projects.find((p) => p.id === id)!;
  repo.addInternalLog(id, "admin", "仅内部维护信息");
  assert.equal(repo.listInternalLogs(id).length, 1);
  assert.equal(repo.listProjectChangelogs(id).length, 0);
  assert.equal(read().version_days, null);
  const insert = getDb().prepare(`INSERT INTO project_changelogs(project_id,version,content,created_at)
    VALUES (?,?,'公开更新',datetime('now','localtime',?))`);
  insert.run(id, "v1", "-120 days");
  insert.run(id, "v2", "-40 days");
  repo.updateProject(id, parsed.data);
  assert.equal(read().latest_version, "v2");
  assert.equal(read().version_days, 40);
  assert.equal(read().version_gap, 80);
  assert.doesNotMatch(JSON.stringify(exportProjectPackage({ ids: [id] })), /仅内部维护信息/);
});

it("项目来源和成本仅后台保存，快编与旧客户端更新不覆盖来源或交付", async () => {
  const repo = await import("../src/lib/projects-repo");
  const id = "project-cost-test";
  const base = { title: "价格测试", status: "published", deliveryCode: "abcd" };
  const parsed = parseProjectInput({
    ...base, sourceName: "secretVendor", sourceDir: "/private/path",
    repoUrl: "git@example.test:private/repo", cost: "49.99",
  });
  assert.ok(parsed.ok);
  assert.ok(repo.createProject(id, parsed.data));
  const read = () => getDb().prepare("SELECT * FROM projects WHERE id = ?").get(id) as Record<string, unknown>;
  const legacy = parseProjectInput(base);
  assert.ok(legacy.ok);
  repo.updateProject(id, legacy.data);
  repo.quickEditProject(id, "¥159", "C-002", "内部说明");
  const row = read();
  assert.equal(row.cost_cents, 4999);
  assert.equal(row.source_name, "secretVendor");
  assert.equal(row.source_dir, "/private/path");
  assert.equal(row.repo_url, "git@example.test:private/repo");
  assert.equal(row.internal_code, "C-002");
  assert.equal(row.price, "¥159");
  assert.equal(row.delivery_code, "abcd");
  for (const value of [getProjectById(id), getProjectForDelivery(id), exportProjectPackage({ ids: [id] })]) {
    assert.doesNotMatch(JSON.stringify(value), /secretVendor|private\/path|private\/repo|4999|cost_cents|内部说明/);
  }
  for (const cost of ["-1", "1.234", "NaN"]) assert.equal(parseProjectInput({ ...base, cost }).ok, false);
  for (const cost of ["0", ""]) {
    const change = parseProjectInput({ ...base, cost });
    assert.ok(change.ok);
    repo.updateProject(id, change.data);
    assert.equal(read().cost_cents, cost ? 0 : null);
  }
});

it("批量追加、移除和替换标签，超过上限不部分写入", async () => {
  const repo = await import("../src/lib/projects-repo");
  const ids = ["batch-tags-a", "batch-tags-b"];
  const read = () => repo.listAdminProjects(false).projects.filter((p) => ids.includes(p.id)).map((p) => p.tags);
  for (const id of ids) {
    const parsed = parseProjectInput({ title: id, tags: ["初始"] });
    assert.ok(parsed.ok);
    assert.ok(repo.createProject(id, parsed.data));
  }
  assert.equal(repo.bulkEditTags(ids, "add", ["初始", "追加"]).affected, 2);
  assert.deepEqual(read(), [["初始", "追加"], ["初始", "追加"]]);
  repo.bulkEditTags(ids, "remove", ["初始"]);
  assert.deepEqual(read(), [["追加"], ["追加"]]);
  repo.bulkEditTags(ids, "replace", ["替换"]);
  assert.deepEqual(read(), [["替换"], ["替换"]]);
  repo.bulkEditTags([ids[1]], "replace", Array.from({ length: 30 }, (_, i) => "标签" + i));
  const before = read();
  assert.ok(repo.bulkEditTags(ids, "add", ["越界"]).error);
  assert.deepEqual(read(), before);
});

it("相册媒体完整度、重复编码及价格排序", async () => {
  const { duplicateCodes, missingContent, sortProjects } = await import("../src/components/admin/projects/project-list");
  const { emptyDetail } = await import("../src/lib/detail");
  const sample = { cover: "/a.jpg", gallery: ["/a.webm"], video_id: null, detail: emptyDetail() };
  assert.deepEqual(missingContent(sample), ["缺截图", "缺详情"]);
  assert.deepEqual(missingContent({ ...sample, cover: null, gallery: ["/a.jpg"] }), ["缺封面", "缺视频", "缺详情"]);
  assert.deepEqual(duplicateCodes([" AbC", "abc", null, ""].map((internal_code) => ({ internal_code }))), new Set(["abc"]));
  const rows = ["¥1,000", "面议", "¥3", "¥11"].map((price) => ({ price })) as Parameters<typeof sortProjects>[0];
  assert.deepEqual(sortProjects(rows, "price-asc").map((r) => r.price), ["¥3", "¥11", "¥1,000", "面议"]);
});
