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
const {
  GitHubReleaseProvider,
  getProviderConfigStatus,
  readReleaseToken,
  saveDbReleaseToken,
} = await import("../src/lib/updater/provider");
const { getDb } = await import("../src/lib/db");
const { encryptSecret, decryptSecret } = await import("../src/lib/crypto");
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

test("Release Token 使用 AES-256-GCM 加密存库且不被明文暴露", () => {
  delete process.env.RELEASE_TOKEN_FILE;
  delete process.env.RELEASE_TOKEN;

  const plain = "github_pat_test_secret_token_123456";
  const enc = encryptSecret(plain);
  assert.ok(enc.startsWith("enc:v1:"));
  assert.equal(enc.includes(plain), false);
  assert.equal(decryptSecret(enc), plain);
  assert.equal(decryptSecret(enc + "x"), null);

  saveDbReleaseToken(plain);
  const rawRow = getDb()
    .prepare("SELECT value FROM site_settings WHERE key = ?")
    .get("update_release_token_enc") as { value: string } | undefined;
  assert.ok(rawRow?.value?.startsWith("enc:v1:"));
  assert.equal(rawRow?.value?.includes(plain), false);
  assert.equal(readReleaseToken(), plain);
  assert.equal(getProviderConfigStatus().tokenSource, "db");
  assert.equal(getProviderConfigStatus().dbTokenConfigured, true);

  saveDbReleaseToken(null);
  assert.equal(readReleaseToken(), null);
  assert.equal(getProviderConfigStatus().tokenSource, "none");
  assert.equal(getProviderConfigStatus().dbTokenConfigured, false);
});
