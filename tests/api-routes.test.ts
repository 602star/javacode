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
const { redactString } = await import("../src/lib/observability/redact");
const { proxy } = await import("../src/proxy");
const issueCodeRoute = await import("../src/app/api/integration/issue-code/route");
const lookupRoute = await import("../src/app/api/redeem/lookup/route");
const forgotPwdRoute = await import("../src/app/api/user/forgot-password/route");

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
});
