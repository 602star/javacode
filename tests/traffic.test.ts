import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cn-visits-"));
process.env.APP_DATA_DIR = dir;
process.env.ADMIN_SESSION_SECRET = "local-test-only-traffic-123456789";
process.env.TRUSTED_PROXIES = "";
const { getObsDb } = await import("../src/lib/obs-db");
const { getDb, resetDb } = await import("../src/lib/db");
const { recordTrafficPageView, recordAction } = await import("../src/lib/observability/traffic");
const { analytics, sessionTrail } = await import("../src/lib/observability/analytics");
const { observeHttp } = await import("../src/lib/observability/access");
const { accessQuery } = await import("../src/lib/observability/access-query");
const { maskIp, sourceHost, safePath, regionFor, client } = await import("../src/lib/observability/audience");
const { runRetentionCleanup } = await import("../src/lib/observability/retention");
const db = getObsDb();
const userAgent = "Mozilla/5.0 Windows Chrome/137.0";
const visitorKey = "samplevisitor123";
after(() => {
  db.close();
  resetDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("隐私、离线地区和终端识别", () => {
  assert.equal(safePath("/api/download/abc?code=secret"), "/api/download/:token");
  assert.equal(safePath("/admin-gate/private"), "/admin-gate/:hidden");
  assert.equal(sourceHost("https://search.example/q?key=secret", "foo"), "search.example");
  assert.equal(maskIp("::ffff:120.24.78.68"), "120.24.*.*");
  assert.equal(maskIp("2001:abcd:1234::1"), "2001:abcd:*");
  assert.equal(regionFor("192.168.2.1"), "局域网");
  assert.match(regionFor("120.24.78.68"), /广东/);
  assert.equal(client("iPhone Mobile MicroMessenger").browser, "微信");
});

test("同一访客登录前后连续，重复上报和爬虫过滤，只有同项目顺序转化才计入漏斗", () => {
  const page = { visitorKey, path: "/project/1", userAgent, eventId: "page-one", source: "example.org" };
  assert.equal(recordTrafficPageView(page).recorded, true);
  assert.equal(recordTrafficPageView(page).reason, "duplicate_event");
  assert.equal(recordTrafficPageView({ ...page, userAgent: "Googlebot" }).recorded, false);
  const action = { visitorKey, project: "1", requestId: "test-id" };
  recordAction({ ...action, kind: "download" });
  recordAction({ ...action, kind: "register", project: null });
  recordTrafficPageView({ ...page, userId: 8, eventId: "two" });
  recordAction({ ...action, kind: "redeem", project: "2" });
  recordAction({ ...action, kind: "redeem" });
  recordAction({ ...action, kind: "redirect" });
  const query = new URLSearchParams({
    from: new Date(Date.now() - 600000).toISOString(),
    to: new Date(Date.now() + 60000).toISOString(),
  });
  const first = analytics(query);
  assert.equal(first.pv, 2);
  assert.equal(first.uv, 1);
  assert.equal(first.sessions, 1);
  assert.equal(first.logged, 1);
  assert.equal(first.sources[0].value, 1);
  assert.deepEqual(first.funnel, [1, 1, 1, 0]);
  recordAction({ ...action, kind: "download" });
  const data = analytics(query);
  assert.deepEqual(data.funnel, [1, 1, 1, 1]);
  assert.equal(data.ranking[0].downloads, 1);
  assert.equal(sessionTrail(data.recent[0].session).length, 8);
  assert.equal(JSON.stringify(data).includes(visitorKey), false);
  assert.equal(
    (db.prepare("SELECT COUNT(DISTINCT granularity) n FROM obs_traffic_buckets").get() as { n: number }).n,
    3,
  );
});

test("非整点按本地时间归桶、补零、跨桶去重，升级前旧汇总不重复", () => {
  const start = "2025-01-01T16:00:00.000Z";
  const query = new URLSearchParams({ from: start, to: "2025-01-01T19:00:00.000Z", offset: "-480" });
  db.prepare("UPDATE obs_visits SET at=? WHERE id=1").run("2025-01-01T16:02:41.000Z");
  db.prepare("UPDATE obs_visits SET at=? WHERE id=4").run("2025-01-01T16:45:55.000Z");
  let data = analytics(query);
  assert.deepEqual(
    data.trend.map((p) => p.pv),
    [2, 0, 0],
  );
  assert.deepEqual(
    data.trend.map((p) => p.uv),
    [1, 0, 0],
  );
  db.prepare("UPDATE obs_visits SET at=? WHERE id=4").run("2025-01-01T18:03:22.000Z");
  data = analytics(query);
  assert.deepEqual(
    data.trend.map((p) => p.pv),
    [1, 0, 1],
  );
  assert.equal(data.uv, 1);
  query.set("to", "2025-01-01T16:05:00.000Z");
  assert.deepEqual(
    analytics(query).trend.map((p) => p.pv),
    [0, 0, 1, 0, 0],
  );
  db.prepare("INSERT INTO obs_traffic_buckets VALUES(?,?,?,?,?,?)").run(
    start,
    "hour",
    "/project/:id",
    "未知",
    6,
    2,
  );
  query.set("to", "2025-01-04T16:00:00.000Z");
  data = analytics(query);
  assert.equal(data.historical, true);
  assert.deepEqual(
    data.trend.map((p) => p.pv),
    [7, 0, 0],
  );
});

test("真实 HTTP 响应只计一次，筛选、游标、导出与脱敏一致", async () => {
  observeHttp();
  const server = createServer((req, res) => {
    res.statusCode = req.url === "/missing" ? 404 : 200;
    res.end("ok");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const addr = server.address();
    assert(addr && typeof addr !== "string");
    for (const p of [
      "/project/12?token=hidden",
      "/missing",
      "/api/download/secret",
      "/api/health",
      "/_next/static/app.js",
    ]) {
      const res = await fetch("http://127.0.0.1:" + addr.port + p, {
        headers: { "User-Agent": userAgent, "x-forwarded-for": "120.24.78.68", "cf-ipcountry": "US" },
      });
      await res.text();
    }
    const all = accessQuery(new URLSearchParams(), 10);
    assert.equal(all.summary?.total, 3);
    assert.equal(all.summary?.success, 2);
    assert.equal(all.summary?.client, 1);
    assert.equal(all.rows[0].region, "局域网");
    assert.equal(all.rows[0].ip, "127.0.*.*");
    assert.doesNotMatch(JSON.stringify(all), /secret|token=hidden/);
    assert.equal(accessQuery(new URLSearchParams(), 10, Number(all.rows[0].id)).rows.length, 2);
    const params = new URLSearchParams({
      status: "2xx",
      scope: "web",
      ip: "127.0",
      method: "GET",
      q: "project",
    });
    const filtered = accessQuery(params, 10);
    assert.equal(filtered.rows.length, 1);
    assert.deepEqual(filtered.rows, accessQuery(params, 10, 0, true).rows);
    assert.equal(accessQuery(new URLSearchParams({ status: "issues" }), 10).rows.length, 1);
  } finally {
    server.close();
  }
});

test("到期普通请求独立清理，错误、慢请求保留更久", () => {
  getDb().prepare("UPDATE site_settings SET value='2' WHERE key='obs_access_days'").run();
  db.prepare("UPDATE obs_http_error_events SET occurred_at=?").run(
    new Date(Date.now() - 3 * 86400000).toISOString(),
  );
  db.prepare("UPDATE obs_http_error_events SET duration_ms=1220 WHERE path LIKE '/project/%'").run();
  runRetentionCleanup();
  const rows = accessQuery(new URLSearchParams(), 10);
  assert.equal(rows.summary?.total, 2);
  assert.equal(rows.summary?.slow, 1);
  assert.equal(rows.summary?.client, 1);
});
