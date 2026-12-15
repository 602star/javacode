import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { verifyManifestSignature } from "../src/lib/updater/crypto";
import { acquireUpdateLock, ensureRuntimeLayout, releaseUpdateLock, writeUpdateState, readUpdateState } from "../src/lib/updater/state";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "updater-"));
process.env.APP_RUNTIME_DIR = tmp;
process.env.APP_DATA_DIR = tmp;
const { GitHubReleaseProvider } = await import("../src/lib/updater/provider");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("发布清单必须通过 Ed25519 验签，空配置回退到镜像公钥", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const bytes = Buffer.from('{"version":"1.0.0"}');
  const sig = crypto.sign(null, bytes, privateKey).toString("base64");
  process.env.UPDATE_SIGNING_PUBLIC_KEYS = "";
  process.env.IMAGE_SIGNING_PUBLIC_KEYS = "";
  delete process.env.UPDATE_SIGNING_PUBLIC_KEY_FILE;
  process.env.ALLOW_UNSIGNED_UPDATES = "1";
  assert.equal(verifyManifestSignature(bytes, sig).ok, false);
  process.env.IMAGE_SIGNING_PUBLIC_KEYS = publicKey.export({ type: "spki", format: "pem" }).toString();
  assert.equal(verifyManifestSignature(bytes, sig).ok, true);
  assert.equal(verifyManifestSignature(Buffer.concat([bytes, Buffer.from(" ")]), sig).ok, false);
});

test("慢任务不能被抢锁，状态写入失败必须上报", () => {
  assert.ok(ensureRuntimeLayout().writable);
  assert.ok(acquireUpdateLock("apply").ok);
  fs.utimesSync(path.join(tmp, "update.lock"), 0, 0);
  assert.equal(acquireUpdateLock("restart").ok, false);
  releaseUpdateLock();
  fs.mkdirSync(path.join(tmp, "update-state.json"));
  assert.throws(() => writeUpdateState(readUpdateState()));
});

test("只向目标仓库的 GitHub API 发送 Token，跳转后不携带凭据", async t => {
  const apiUrl = "https://api.github.com/repos/example/site/releases/assets/1";
  const url = "https://release-assets.githubusercontent.com/file";
  const asset = { apiUrl, name: "manifest.json", size: 2, browserDownloadUrl: "" };
  const provider = new GitHubReleaseProvider("Example/site", "test");
  const destination = path.join(tmp, "manifest");
  const request = t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (input === apiUrl) {
      assert.equal(headers.get("Authorization"), "Bearer test");
      return Response.redirect(url, 302);
    }
    assert.equal(input, url);
    assert.equal(headers.has("Authorization"), false);
    return new Response("{}");
  });
  await assert.rejects(provider.downloadAsset({ ...asset, apiUrl: url }, destination, 10));
  assert.equal(request.mock.callCount(), 0);
  await provider.downloadAsset(asset, destination, 10);
  assert.equal(fs.readFileSync(destination, "utf8"), "{}");
  await assert.rejects(provider.downloadAsset({ ...asset, size: 3 }, destination, 10), /长度/);
});
