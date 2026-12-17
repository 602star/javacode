import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { NextRequest } from "next/server";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codenice-api-test-"));
process.env.APP_DATA_DIR = tmpDir;
process.env.ADMIN_SESSION_SECRET = "test-secret-key-for-api-route-tests-123456";

const { getDb, resetDb } = await import("../src/lib/db");
const { createGrant, claimGrantByCode, listGrantsByUser } = await import(
  "../src/lib/grants"
);
const { createUser } = await import("../src/lib/users");
const { getProjectById, getProjects } = await import("../src/lib/projects");
const { retryDueOutboxEmails } = await import("../src/lib/mailer");
const { normalizeDetail, isEmptyDetail, detailToColumn } = await import(
  "../src/lib/detail"
);
const { createBundle, listBundles, updateBundle, deleteBundle } = await import(
  "../src/lib/bundles"
);
const { exportProjectPackage } = await import("../src/lib/project-export");
const { toggleFavorite, listFavoriteProjects } = await import("../src/lib/favorites");
const { createDbBackup } = await import("../src/lib/backup");
const { redactString } = await import("../src/lib/observability/redact");
const { proxy } = await import("../src/proxy");
const issueCodeRoute = await import("../src/app/api/integration/issue-code/route");
const lookupRoute = await import("../src/app/api/redeem/lookup/route");
const forgotPwdRoute = await import("../src/app/api/user/forgot-password/route");
const logoutRoute = await import("../src/app/api/user/logout/route");

after(() => {
  resetDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("核心 API 与安全流程集成测试", () => {
  it("proxy CSRF 防护：拦截 cross-site 与 Origin 不匹配的写请求，放行 GET 与同源 POST", () => {
    const getReq = new NextRequest("http://localhost:3789/api/admin/projects", {
      method: "GET",
      headers: { host: "localhost:3789", "sec-fetch-site": "cross-site" },
    });
    assert.equal(proxy(getReq).status, 200);

    const badSiteReq = new NextRequest("http://localhost:3789/api/admin/projects", {
      method: "POST",
      headers: { host: "localhost:3789", "sec-fetch-site": "cross-site" },
    });
    assert.equal(proxy(badSiteReq).status, 403);

    const badOriginReq = new NextRequest("http://localhost:3789/api/user/profile", {
      method: "PATCH",
      headers: { host: "localhost:3789", origin: "https://evil.example.com" },
    });
    assert.equal(proxy(badOriginReq).status, 403);

    const sameOriginReq = new NextRequest("http://localhost:3789/api/user/profile", {
      method: "PATCH",
      headers: {
        host: "localhost:3789",
        origin: "http://localhost:3789",
        "sec-fetch-site": "same-origin",
      },
    });
    assert.equal(proxy(sameOriginReq).status, 200);
  });

  it("redactString 自动脱敏 /api/download/<token> 路径", () => {
    const raw = "GET /api/download/0123456789abcdef0123456789abcdef0123456789abcdef?channel=file";
    const redacted = redactString(raw);
    assert.ok(!redacted.includes("0123456789abcdef"));
    assert.ok(redacted.includes("/api/download/[REDACTED]"));
  });

  it("发卡 API /api/integration/issue-code 支持幂等订单号且正确校验密钥", async () => {
    const db = getDb();
    db.prepare(
      `INSERT INTO site_settings (key, value) VALUES ('issue_api_enabled', 'true')
       ON CONFLICT(key) DO UPDATE SET value = 'true'`
    ).run();
    db.prepare(
      `INSERT INTO site_settings (key, value) VALUES ('issue_api_secret', 'super-secret-issue-key-123456')
       ON CONFLICT(key) DO UPDATE SET value = 'super-secret-issue-key-123456'`
    ).run();

    const firstProj = db
      .prepare("SELECT id FROM projects WHERE status = 'published' LIMIT 1")
      .get() as { id: string };
    assert.ok(firstProj?.id);

    // 错误密钥 -> 401
    const unauthReq = new NextRequest("http://localhost:3789/api/integration/issue-code", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "wrong-key-1234" },
      body: JSON.stringify({ projectId: firstProj.id, orderNo: "ORD-20260001" }),
    });
    const unauthRes = await issueCodeRoute.POST(unauthReq);
    assert.equal(unauthRes.status, 401);

    // 正确密钥 + autoGenerate -> 首次发码
    const req1 = new NextRequest("http://localhost:3789/api/integration/issue-code", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer super-secret-issue-key-123456",
      },
      body: JSON.stringify({
        projectId: firstProj.id,
        count: 1,
        orderNo: "ORD-20260001",
        autoGenerate: true,
      }),
    });
    const res1 = await issueCodeRoute.POST(req1);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.ok, true);
    assert.equal(body1.idempotent, false);
    assert.equal(body1.codes.length, 1);

    // 同 orderNo 再次请求 -> 幂等返回同一张码
    const req2 = new NextRequest("http://localhost:3789/api/integration/issue-code", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": "super-secret-issue-key-123456",
      },
      body: JSON.stringify({
        projectId: firstProj.id,
        count: 1,
        orderNo: "ORD-20260001",
        autoGenerate: true,
      }),
    });
    const res2 = await issueCodeRoute.POST(req2);
    const body2 = await res2.json();
    assert.equal(body2.ok, true);
    assert.equal(body2.idempotent, true);
    assert.deepEqual(body2.codes, body1.codes);

    // 自助查单 API 凭 orderNo 查回兑换码
    const lookupOrderReq = new NextRequest("http://localhost:3789/api/redeem/lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "order", orderNo: "ORD-20260001" }),
    });
    const lookupOrderRes = await lookupRoute.POST(lookupOrderReq);
    assert.equal(lookupOrderRes.status, 200);
    const lookupOrderBody = await lookupOrderRes.json();
    assert.equal(lookupOrderBody.orders[0].code, body1.codes[0]);
  });

  it("套餐码按码认领可一次性认领全部多项目凭证，且支持兑换码+邮箱自助找回", async () => {
    const db = getDb();
    const projs = db
      .prepare("SELECT id FROM projects WHERE status = 'published' LIMIT 2")
      .all() as Array<{ id: string }>;
    assert.ok(projs.length >= 2);

    const bundleCode = "CN-BUND-TEST-9999";
    createGrant({
      projectId: projs[0].id,
      userId: null,
      email: "bundle-buyer@example.com",
      code: bundleCode,
      expireDays: 30,
      maxDownloads: 5,
    });
    createGrant({
      projectId: projs[1].id,
      userId: null,
      email: "bundle-buyer@example.com",
      code: bundleCode,
      expireDays: 30,
      maxDownloads: 5,
    });

    // 找回下载接口：正确兑换码+邮箱返回 2 个项目
    const okLookup = await lookupRoute.POST(
      new NextRequest("http://localhost:3789/api/redeem/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "code_email",
          code: bundleCode,
          email: "bundle-buyer@example.com",
        }),
      })
    );
    assert.equal(okLookup.status, 200);
    const okData = await okLookup.json();
    assert.equal(okData.items.length, 2);

    // 错误邮箱 -> 404
    const badLookup = await lookupRoute.POST(
      new NextRequest("http://localhost:3789/api/redeem/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "code_email",
          code: bundleCode,
          email: "wrong@example.com",
        }),
      })
    );
    assert.equal(badLookup.status, 404);

    // 用户认领套餐码 -> 2 条凭证全部绑定
    const u = createUser("bundle-owner@example.com", "pass123456", "套餐买家");
    assert.equal(u.ok, true);
    if (u.ok) {
      const claimed = claimGrantByCode(u.user.id, bundleCode);
      assert.equal(claimed.ok, true);
      if (claimed.ok) {
        assert.equal(claimed.claimedCount, 2);
      }
      const userGrants = listGrantsByUser(u.user.id);
      assert.equal(userGrants.length, 2);
    }
  });

  it("未配置 SMTP 时找回密码接口返回 503 提示联系客服，不假成功", async () => {
    const res = await forgotPwdRoute.POST(
      new NextRequest("http://localhost:3789/api/user/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "anyone@example.com" }),
      })
    );
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.ok(String(data.error || "").includes("尚未配置邮件"));
  });

  it("定时上架 publish_at：未来时间对前台隐藏，过去时间对前台可见，且 resetDb 可安全重连", () => {
    const db = getDb();
    db.prepare(
      `INSERT INTO projects (id, title, summary, tags, category, status, publish_at, updated_at)
       VALUES ('future-proj', '未来项目', '简介', '[]', 'featured', 'published', '2099-01-01 00:00:00', '2026-12-16')`
    ).run();

    assert.equal(getProjectById("future-proj"), undefined);
    assert.ok(!getProjects().some((p) => p.id === "future-proj"));

    db.prepare(
      "UPDATE projects SET publish_at = '2020-01-01 00:00:00' WHERE id = 'future-proj'"
    ).run();
    assert.ok(getProjectById("future-proj"));

    resetDb();
    assert.ok(getProjectById("future-proj"));
  });

  it("发卡 API 拦截已软删除或未上架项目，且未配置 SMTP 时发件箱补偿重试安全跳过", async () => {
    const db = getDb();
    db.prepare(
      `INSERT INTO projects (id, title, summary, tags, category, status, deleted_at, updated_at)
       VALUES ('trashed-proj', '已删项目', '简介', '[]', 'featured', 'draft', datetime('now','localtime'), '2026-12-16')`
    ).run();
    db.prepare(
      `INSERT INTO projects (id, title, summary, tags, category, status, updated_at)
       VALUES ('draft-proj', '草稿项目', '简介', '[]', 'featured', 'draft', '2026-12-16')`
    ).run();

    const trashedRes = await issueCodeRoute.POST(
      new NextRequest("http://localhost:3789/api/integration/issue-code", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": "super-secret-issue-key-123456",
        },
        body: JSON.stringify({
          projectId: "trashed-proj",
          orderNo: "ORD-TRASH-1",
          autoGenerate: true,
        }),
      })
    );
    assert.equal(trashedRes.status, 404);

    const draftRes = await issueCodeRoute.POST(
      new NextRequest("http://localhost:3789/api/integration/issue-code", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": "super-secret-issue-key-123456",
        },
        body: JSON.stringify({
          projectId: "draft-proj",
          orderNo: "ORD-DRAFT-1",
          autoGenerate: true,
        }),
      })
    );
    assert.equal(draftRes.status, 409);

    const retrySummary = await retryDueOutboxEmails();
    assert.ok(retrySummary.includes("跳过"));
  });

  it("项目级售前问答（faqs）支持规范化、判空与序列化往返", () => {
    const d = normalizeDetail({
      faqs: [
        { q: " 支持 Mac 吗？ ", a: " 支持 Intel 与 M 系列芯片 " },
        { question: "含 SQL 吗？", answer: "包含完整初始化脚本" },
        { q: "", a: "" },
        "invalid-item",
      ],
    });
    assert.equal(d.faqs?.length, 2);
    assert.equal(d.faqs?.[0].q, "支持 Mac 吗？");
    assert.equal(d.faqs?.[1].q, "含 SQL 吗？");
    assert.equal(isEmptyDetail(d), false);

    const col = detailToColumn(d);
    assert.ok(col);
    const restored = normalizeDetail(col);
    assert.deepEqual(restored.faqs, d.faqs);
  });

  it("套餐合集支持创建、自动计算原价与立省金额、前台过滤未上架项目与删除", () => {
    const db = getDb();
    const projs = db
      .prepare(
        "SELECT id, price FROM projects WHERE status = 'published' AND deleted_at IS NULL LIMIT 2"
      )
      .all() as Array<{ id: string; price: string | null }>;
    assert.equal(projs.length, 2);

    // 少于 2 个项目应拒绝
    const bad = createBundle({
      title: "无效单品套餐",
      projectIds: [projs[0].id],
      price: "¥99",
    });
    assert.equal(bad.ok, false);

    // 正常创建套餐
    const created = createBundle({
      title: "毕设全栈精选包",
      subtitle: "一次解锁两个项目",
      projectIds: [projs[0].id, projs[1].id],
      price: "¥50",
      sortOrder: 10,
      enabled: true,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const pubList = listBundles({ onlyEnabled: true });
    const found = pubList.find((b) => b.id === created.id);
    assert.ok(found);
    assert.equal(found.projects.length, 2);
    assert.ok(found.savingsAmount > 0);
    assert.ok(found.computedOriginalPrice?.startsWith("¥"));

    // 隐藏后前台不可见
    const upd = updateBundle(created.id, {
      title: "毕设全栈精选包",
      projectIds: [projs[0].id, projs[1].id],
      price: "¥50",
      enabled: false,
    });
    assert.equal(upd.ok, true);
    assert.equal(
      listBundles({ onlyEnabled: true }).some((b) => b.id === created.id),
      false
    );

    const del = deleteBundle(created.id);
    assert.equal(del.ok, true);
  });

  it("发卡 API 单项目发码严格隔离 code_type，不混发多项目套餐码", async () => {
    const db = getDb();
    const projs = db
      .prepare(
        "SELECT id FROM projects WHERE status = 'published' AND deleted_at IS NULL LIMIT 2"
      )
      .all() as Array<{ id: string }>;
    assert.equal(projs.length, 2);
    const [p1, p2] = projs;

    // 仅为 p1 放入一张 unused 的套餐码（project_id 存首项目 p1，code_type = 'bundle'）
    db.prepare(
      "DELETE FROM redeem_codes WHERE project_id = ? AND status = 'unused'"
    ).run(p1.id);
    db.prepare(
      `INSERT INTO redeem_codes (code, project_id, code_type, bundle_project_ids, status)
       VALUES ('BUNDLE-ONLY-CODE', ?, 'bundle', ?, 'unused')`
    ).run(p1.id, JSON.stringify([p1.id, p2.id]));

    // 单项目发卡（autoGenerate = false）不得把套餐码发出去，应返回 409 库存不足
    const res = await issueCodeRoute.POST(
      new NextRequest("http://localhost:3789/api/integration/issue-code", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": "super-secret-issue-key-123456",
        },
        body: JSON.stringify({
          projectId: p1.id,
          orderNo: "ORD-NO-BUNDLE-LEAK-1",
          autoGenerate: false,
        }),
      })
    );
    assert.equal(res.status, 409);

    // 确认套餐码仍保持 unused 未被发出
    const row = db
      .prepare("SELECT status, issued_order_no FROM redeem_codes WHERE code = ?")
      .get("BUNDLE-ONLY-CODE") as { status: string; issued_order_no: string | null };
    assert.equal(row.status, "unused");
    assert.equal(row.issued_order_no, null);
  });

  it("项目导出排除软删除项目，且收藏列表过滤软删除与未到期定时上架项目", () => {
    const db = getDb();
    const u = createUser("fav-guard@example.com", "StrongPass123!");
    assert.equal(u.ok, true);
    if (!u.ok) return;

    // 分别插入一个软删除项目和一个未来定时上架项目
    db.prepare(
      `INSERT OR REPLACE INTO projects (id, title, summary, tags, category, status, deleted_at, updated_at)
       VALUES ('exp-trashed', '回收站项目', '简介', '[]', 'featured', 'published', datetime('now','localtime'), '2026-12-16')`
    ).run();
    db.prepare(
      `INSERT OR REPLACE INTO projects (id, title, summary, tags, category, status, publish_at, updated_at)
       VALUES ('fav-future', '未来定时项目', '简介', '[]', 'featured', 'published', '2099-01-01 00:00:00', '2026-12-16')`
    ).run();

    // 导出包不应包含软删除项目
    const pkg = exportProjectPackage();
    assert.equal(
      pkg.projects.some((p) => p.title === "回收站项目"),
      false
    );

    // 即使库里存在收藏记录，listFavoriteProjects 也应过滤软删除和未来定时项目
    toggleFavorite(u.user.id, "exp-trashed");
    toggleFavorite(u.user.id, "fav-future");
    const favs = listFavoriteProjects(u.user.id);
    assert.equal(
      favs.some((p) => p.project_id === "exp-trashed" || p.project_id === "fav-future"),
      false
    );
  });

  it("退出登录接口一并清理 grant_* 凭证 Cookie，且在线备份原子写入同秒不冲突", async () => {
    const logoutReq = new NextRequest("http://localhost:3789/api/user/logout", {
      method: "POST",
      headers: {
        cookie: "user_token=abc; grant_proj1=tok1; grant_proj2=tok2; other_cookie=keep",
      },
    });
    const logoutRes = await logoutRoute.POST(logoutReq);
    assert.equal(logoutRes.status, 200);
    const setCookies = logoutRes.headers.getSetCookie().join("\n");
    assert.ok(setCookies.includes("user_token=;"));
    assert.ok(setCookies.includes("grant_proj1=;"));
    assert.ok(setCookies.includes("grant_proj2=;"));
    assert.equal(setCookies.includes("other_cookie="), false);

    // 同秒连续两次在线备份应生成两个互不覆盖的完整文件，且不残留 .partial
    const [b1, b2] = await Promise.all([
      createDbBackup("test"),
      createDbBackup("test"),
    ]);
    assert.notEqual(b1.name, b2.name);
    assert.ok(b1.sizeBytes > 0 && b2.sizeBytes > 0);
    const files = fs.readdirSync(path.join(tmpDir, "backups"));
    assert.equal(files.some((f) => f.endsWith(".partial")), false);
  });
});
