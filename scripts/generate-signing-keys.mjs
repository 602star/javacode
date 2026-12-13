/**
 * 生成 Ed25519 更新签名公私钥对（设计基线 3.1 / 5.2）。
 *
 * 用法：
 *   node scripts/generate-signing-keys.mjs
 *
 * 输出：
 * - UPDATE_SIGNING_PRIVATE_KEY（Base64 PEM）：仅存入 GitHub Actions Secrets，绝不提交仓库或镜像；
 * - UPDATE_SIGNING_PUBLIC_KEYS（Base64 PEM）：可安全写入 Dockerfile ARG 或 docker-compose .env。
 */
import crypto from "node:crypto";

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

console.log("=== Ed25519 更新签名密钥对已生成 ===\n");
console.log("1) [CI Secret - 绝不入库/不进镜像] UPDATE_SIGNING_PRIVATE_KEY (Base64):");
console.log(Buffer.from(privPem, "utf8").toString("base64"));
console.log("\n2) [可进镜像 / .env] UPDATE_SIGNING_PUBLIC_KEYS (Base64):");
console.log(Buffer.from(pubPem, "utf8").toString("base64"));
console.log("\n3) 公钥原文 PEM:");
console.log(pubPem);
