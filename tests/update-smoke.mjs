// npm run build 后执行。只模拟 GitHub 请求，使用真实的签名包、SQLite、管理 API 和启动器。
import Database from "better-sqlite3";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "codenice-smoke-"));
const runtime = path.join(temp, "runtime");
const storage = path.join(temp, "storage");
const bootstrap = path.join(temp, "bootstrap");
const stateFile = path.join(runtime, "update-state.json");
const state = () => JSON.parse(fs.readFileSync(stateFile, "utf8"));
const password = crypto.randomBytes(18).toString("hex");
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pub = Buffer.from(publicKey.export({ type: "spki", format: "pem" })).toString("base64");
const listener = net.createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
listener.close();
const base = "http://127.0.0.1:" + port;
let child;
let cookie = "";

async function until(condition) {
  for (let i = 0; i < 150; i++) {
    if (child?.exitCode != null) throw new Error("进程意外退出");
    if (await condition()) return;
    await sleep(200);
  }
  throw new Error("等待超时 " + (fs.existsSync(stateFile) ? JSON.stringify(state()) : ""));
}

async function start(version) {
  child = spawn(process.execPath, ["deploy/launcher.mjs"], {
    stdio: "inherit",
    env: {
      ...process.env, NODE_OPTIONS: "--import=" + path.join(temp, "fixture.mjs"),
      HOSTNAME: "127.0.0.1", PORT: String(port), APP_BOOTSTRAP_DIR: bootstrap,
      APP_RUNTIME_DIR: runtime, APP_DATA_DIR: path.join(temp, "data"), APP_STORAGE_DIR: storage,
      ADMIN_INITIAL_USERNAME: "admin", ADMIN_INITIAL_PASSWORD: password,
      ADMIN_SESSION_SECRET: password, UPDATE_SIGNING_PUBLIC_KEYS: pub, UPDATE_REPO: "qa/test",
      RELEASE_TOKEN_FILE: "", RELEASE_TOKEN: "", UPDATE_CHANNEL: "stable",
    },
  });
  await until(async () => {
    try {
      const res = await fetch(base + "/api/version");
      return res.ok && (await res.json()).version === version;
    } catch { return false; }
  });
}

async function stop() {
  if (!child || child.exitCode != null || child.signalCode) return;
  const exited = once(child, "exit");
  child.kill();
  await exited;
}

async function post(route, body, status = 200) {
  const res = await fetch(base + "/api/admin/" + route, {
    method: "POST", headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (route === "login") cookie = res.headers.get("set-cookie")?.split(";")[0];
  const json = await res.json();
  assert.equal(res.status, status, JSON.stringify(json));
  return json;
}

try {
  fs.symlinkSync(path.resolve(".next"), path.join(temp, ".next"));
  fs.cpSync("public", path.join(temp, "public"), { recursive: true });
  fs.copyFileSync("package.json", path.join(temp, "package.json"));
  execFileSync(process.execPath, [path.resolve("scripts/build-release.mjs")], {
    cwd: temp, stdio: "inherit",
    env: {
      ...process.env, APP_VERSION: "1.1.0", UPDATE_CHANNEL: "stable", UPDATE_SIGNING_PUBLIC_KEYS: pub,
      UPDATE_SIGNING_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
    },
  });
  const dist = path.join(temp, "dist-release");
  const archive = fs.readdirSync(dist).find(name => name.endsWith(".tar.gz"));
  fs.mkdirSync(bootstrap);
  execFileSync("tar", ["-xzf", path.join(dist, archive), "-C", bootstrap]);
  fs.writeFileSync(path.join(bootstrap, "release-meta.json"), JSON.stringify({ version: "1.0.0" }));
  const legacy = "1234567890123-abcd1234.png";
  fs.writeFileSync(path.join(bootstrap, "public", "covers", legacy), "cover");
  fs.writeFileSync(path.join(temp, "fixture.mjs"), `
    import fs from "node:fs";
    import { fileURLToPath } from "node:url";
    const dir = fileURLToPath(new URL("./dist-release/", import.meta.url));
    const github = "https://api.github.com/repos/qa/test/releases/";
    const assets = fs.readdirSync(dir).map((name, i) => ({
      name, size: fs.statSync(dir + name).size, url: github + "assets/" + i,
    }));
    const real = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = input.url || String(input);
      if (!url.startsWith(github)) return real(input, init);
      const asset = assets.find(a => a.url === url);
      if (asset) return new Response(fs.readFileSync(dir + asset.name));
      return Response.json({tag_name: "v1.1.0", assets});
    };
  `);
  await start("1.0.0");
  const credentials = { username: "admin", password };
  const blocked = await post("login", credentials, 400);
  assert.equal(blocked.error, "请输入图形验证码");

  // 仅在本次测试的临时库中短暂关闭验证码，升级和备份前恢复默认配置。
  const db = new Database(path.join(temp, "data", "app.db"), { fileMustExist: true });
  try {
    const setCaptcha = db.prepare("UPDATE site_settings SET value = ? WHERE key = 'captcha_enabled'");
    assert.equal(setCaptcha.run("false").changes, 1);
    try {
      await post("login", credentials);
      assert.ok(cookie, "管理员登录未返回会话 Cookie");
    } finally {
      setCaptcha.run("true");
    }
  } finally {
    db.close();
  }
  // 在实际的 standalone 包中验证服务端响应采集、访客统计和访问日志关联。
  const view = await fetch(base + "/api/track", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 Chrome/130.0" },
    body: JSON.stringify({ path: "/project/1?token=do-not-log", visitorKey: "qa-smoke-visitor" }),
  });
  assert.equal(view.status, 200);
  const rid = view.headers.get("x-request-id");
  assert.ok(rid);
  const access = await (await fetch(base + "/api/admin/ops/logs?type=access&requestId=" + rid, { headers: { cookie } })).json();
  assert.equal(access.data.total, 1);
  assert.equal(access.data.rows[0].status, 200);
  assert.equal(access.data.rows[0].path, "/api/track");
  const traffic = await (await fetch(base + "/api/admin/ops/traffic?range=1h", { headers: { cookie } })).json();
  assert.equal(traffic.data.pv, 1);
  assert.equal(traffic.data.recent[0].path, "/project/1");
  assert.equal(traffic.data.recent[0].request_id, rid);

  const check = await fetch(base + "/api/admin/updates/check", { headers: { cookie } });
  assert.equal((await check.json()).canAutoUpdate, true);
  const update = { version: "1.1.0", confirm: true };
  const sig = path.join(dist, "manifest.json.sig");
  const signature = fs.readFileSync(sig);
  fs.writeFileSync(sig, Buffer.alloc(signature.length, "A"));
  await post("updates/apply", update, 202);
  await until(() => state().phase === "failed");
  assert.match(state().error, /签名/);
  fs.writeFileSync(sig, signature);
  const exited = once(child, "exit");
  await post("updates/apply", update, 202);
  await post("system/restart", { confirm: true }, 409);
  await until(() => ["failed", "restarting"].includes(state().phase));
  assert.equal(state().phase, "restarting", JSON.stringify(state()));
  assert.equal(fs.readlinkSync(path.join(runtime, "current")), "releases/v1.0.0");
  await exited;
  await start("1.1.0");
  await until(() => state().phase === "completed");
  assert.equal(fs.readdirSync(path.join(temp, "data", "backups")).length, 1);
  assert.equal(await (await fetch(base + "/covers/" + legacy)).text(), "cover");
  await stop();
  await start("1.1.0");
  const rollback = once(child, "exit");
  await post("updates/rollback", { version: "1.0.0", confirm: true });
  await rollback;
  await start("1.0.0");
  await until(() => state().phase === "completed");

  // 入口存在但启动即崩溃，启动器必须自动恢复。
  fs.writeFileSync(path.join(runtime, "releases/v1.1.0/server.js"), "process.exit(1)");
  const crash = once(child, "exit");
  await post("updates/rollback", update);
  await crash;
  await start("1.0.0");
  assert.equal(state().phase, "failed");
  assert.equal(fs.existsSync(path.join(runtime, "update.lock")), false);
  assert.equal(fs.readlinkSync(path.join(runtime, "current")), "releases/v1.0.0");
  const restart = once(child, "exit");
  await post("system/restart", { confirm: true });
  assert.equal(state().phase, "restarting");
  await restart;
  await start("1.0.0");
  await until(() => state().phase === "completed");
  await stop();
  fs.writeFileSync(stateFile, JSON.stringify({ ...state(), phase: "probing", targetVersion: "1.1.0" }));
  fs.writeFileSync(path.join(runtime, "update.lock"), "old");
  await start("1.0.0");
  assert.equal(state().phase, "failed");
  assert.equal(fs.existsSync(path.join(runtime, "update.lock")), false);
  console.log("PASS 重启、探活中断、签名拒绝、升级互斥、在线备份、封面迁移、重建、手动回滚、异常自动恢复");
} finally {
  await stop();
  fs.rmSync(temp, { recursive: true, force: true });
}
