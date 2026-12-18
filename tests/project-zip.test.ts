import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pipeline } from "node:stream/promises";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zip-test-"));
process.env.APP_STORAGE_DIR = tmp;

const { buildProjectZip, readProjectZip, collectMediaNames } = await import("../src/lib/project-zip");
const { COVERS_DIR } = await import("../src/lib/covers");
const { detectVideoExt } = await import("../src/lib/media");
const { isVideoUrl } = await import("../src/lib/video");

describe("项目 ZIP 导出/导入", () => {
  it("带媒体往返，并拒绝非法文件名", async () => {
    fs.mkdirSync(COVERS_DIR, { recursive: true });
    const vid = "1700000000000-aabbccdd.mp4";
    const img = "1700000000001-11223344.webp";
    fs.writeFileSync(path.join(COVERS_DIR, vid), Buffer.alloc(1024 * 1024, 7));
    fs.writeFileSync(path.join(COVERS_DIR, img), Buffer.from("img"));

    const pkg = {
      schemaVersion: 1,
      categories: [],
      tags: [],
      projects: [
        { title: "t", cover: `/covers/${img}`, gallery: [`/covers/${vid}`, "https://x/y.png"], videoId: `/covers/${vid}` },
      ],
    } as never;
    assert.deepEqual(collectMediaNames(pkg).sort(), [img, vid].sort());

    const { stream, mediaCount } = buildProjectZip(pkg);
    assert.equal(mediaCount, 2);
    const zipFile = path.join(tmp, "x.zip");
    await pipeline(stream, fs.createWriteStream(zipFile));

    fs.rmSync(path.join(COVERS_DIR, vid));
    const scan = await readProjectZip(zipFile, { extract: true });
    assert.equal(scan.extracted, 1);
    assert.equal(scan.skipped, 1);
    assert.equal(fs.statSync(path.join(COVERS_DIR, vid)).size, 1024 * 1024);
    assert.ok(scan.json);
  });

  it("视频魔数与地址判断", () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(8)]);
    assert.equal(detectVideoExt(mp4), "mp4");
    const avif = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypavif"), Buffer.alloc(8)]);
    assert.equal(detectVideoExt(avif), null);
    assert.equal(isVideoUrl("/covers/1-aabbccdd.mp4"), true);
    assert.equal(isVideoUrl("/covers/1-aabbccdd.webp"), false);
  });
});
