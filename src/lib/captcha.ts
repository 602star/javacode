import crypto from "node:crypto";
import { getSetting } from "./settings";

/**
 * 轻量自托管 SVG 图形验证码（零外部依赖，国内/内网 100% 可用）。
 *
 * - 4 位去混淆字母数字（剔除 0/O/1/I/l），随机旋转 + 干扰曲线与噪点；
 * - 服务端 HMAC-SHA256 签名挑战令牌（5 分钟过期），内存中记录已消费 nonce 严格防重放；
 * - 通过站点设置 captcha_enabled 控制总开关（默认开启）。
 */

const CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CAPTCHA_TTL_MS = 5 * 60 * 1000;
const MAX_USED_NONCES = 5000;

const g = globalThis as unknown as {
  __usedCaptchaNonces?: Map<string, number>;
  __captchaEphemeralSecret?: string;
};

function getUsedNonces(): Map<string, number> {
  if (!g.__usedCaptchaNonces) {
    g.__usedCaptchaNonces = new Map();
  }
  return g.__usedCaptchaNonces;
}

function getCaptchaSecret(): string {
  if (process.env.ADMIN_SESSION_SECRET) {
    return `captcha:${process.env.ADMIN_SESSION_SECRET}`;
  }
  if (!g.__captchaEphemeralSecret) {
    g.__captchaEphemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  return g.__captchaEphemeralSecret;
}

function signChallenge(nonce: string, expiresAt: number, answerUpper: string): string {
  return crypto
    .createHmac("sha256", getCaptchaSecret())
    .update(`${nonce}.${expiresAt}.${answerUpper}`)
    .digest("hex")
    .slice(0, 32);
}

function pruneExpiredNonces(now: number): void {
  const map = getUsedNonces();
  if (map.size < 500) return;
  for (const [k, exp] of map.entries()) {
    if (exp <= now) map.delete(k);
  }
  if (map.size > MAX_USED_NONCES) {
    const excess = map.size - MAX_USED_NONCES;
    let i = 0;
    for (const k of map.keys()) {
      map.delete(k);
      if (++i >= excess) break;
    }
  }
}

export function isCaptchaEnabled(): boolean {
  return getSetting("captcha_enabled") !== "false";
}

function randInt(min: number, max: number): number {
  return crypto.randomInt(min, max + 1);
}

function buildCaptchaSvg(code: string): string {
  const w = 132;
  const h = 44;
  const colors = ["#c84718", "#1d4ed8", "#0f766e", "#6d28d9", "#b45309", "#1f2937"];

  const lines: string[] = [];
  for (let i = 0; i < 4; i++) {
    const x1 = randInt(0, 30);
    const y1 = randInt(4, h - 4);
    const x2 = randInt(w - 30, w);
    const y2 = randInt(4, h - 4);
    const cx = randInt(30, w - 30);
    const cy = randInt(0, h);
    const c = colors[randInt(0, colors.length - 1)];
    lines.push(
      `<path d="M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}" stroke="${c}" stroke-opacity="0.28" stroke-width="1.4" fill="none"/>`
    );
  }

  const dots: string[] = [];
  for (let i = 0; i < 18; i++) {
    const cx = randInt(4, w - 4);
    const cy = randInt(4, h - 4);
    const r = (randInt(8, 16) / 10).toFixed(1);
    const c = colors[randInt(0, colors.length - 1)];
    dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" fill-opacity="0.25"/>`);
  }

  const glyphs: string[] = [];
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const x = 18 + i * 28 + randInt(-3, 3);
    const y = 30 + randInt(-3, 3);
    const rot = randInt(-18, 18);
    const size = randInt(22, 26);
    const c = colors[randInt(0, colors.length - 1)];
    glyphs.push(
      `<text x="${x}" y="${y}" fill="${c}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="${size}" font-weight="700" transform="rotate(${rot} ${x} ${y})">${ch}</text>`
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="100%" height="100%" rx="8" fill="#f8f5f1"/>
  ${lines.join("")}
  ${dots.join("")}
  ${glyphs.join("")}
</svg>`;
}

export function createCaptchaChallenge(): {
  token: string;
  svgDataUrl: string;
  expiresAt: number;
} {
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += CHARS[crypto.randomInt(0, CHARS.length)];
  }
  const nonce = crypto.randomBytes(10).toString("hex");
  const expiresAt = Date.now() + CAPTCHA_TTL_MS;
  const sig = signChallenge(nonce, expiresAt, code);
  const token = `${nonce}.${expiresAt}.${sig}`;
  const svg = buildCaptchaSvg(code);
  const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  return { token, svgDataUrl, expiresAt };
}

export function verifyCaptcha(
  tokenRaw: unknown,
  codeRaw: unknown
): { ok: true } | { ok: false; error: string } {
  if (!isCaptchaEnabled()) return { ok: true };

  const token = String(tokenRaw ?? "").trim();
  const code = String(codeRaw ?? "").trim().toUpperCase();
  if (!token || !code) {
    return { ok: false, error: "请输入图形验证码" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return { ok: false, error: "验证码无效，请点击图片刷新" };
  }
  const [nonce, expStr, sig] = parts;
  const expiresAt = Number(expStr);
  const now = Date.now();
  if (!nonce || !Number.isFinite(expiresAt) || expiresAt <= now) {
    return { ok: false, error: "验证码已过期，请点击图片刷新" };
  }

  const used = getUsedNonces();
  if (used.has(nonce)) {
    return { ok: false, error: "验证码已失效，请点击图片刷新" };
  }

  const expected = signChallenge(nonce, expiresAt, code);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "验证码不正确，请重新输入" };
  }

  // 校验通过后立即消费 nonce，防止重放
  used.set(nonce, expiresAt);
  pruneExpiredNonces(now);
  return { ok: true };
}
