import { randomInt, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";

const checkRate = createGuardedLimiter({
  perIpMax: 60,
  windowMs: 60 * 1000,
  globalMax: 600,
});

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomSegment(len = 4): string {
  let s = "";
  for (let i = 0; i < len; i++) {
    s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  }
  return s;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * 第三方发卡平台 / 自动化工作流领码接口
 *
 * POST /api/integration/issue-code
 * Header: Authorization: Bearer <issue_api_secret> 或 X-Api-Key: <issue_api_secret>
 * Body: {
 *   projectId: string,           // 目标项目 ID（或 "*" 表示领取全站通兑码）
 *   count?: number,              // 领取数量，默认 1，最大 20
 *   orderNo?: string,            // 外部订单号（强烈建议传入，支持幂等防重发）
 *   channel?: string,            // 渠道名，如 "mianbaoduo" / "afdian"
 *   autoGenerate?: boolean,      // 库存不足时是否自动补生成，默认 false
 *   prefix?: string              // 自动生成前缀，默认 "CN"
 * }
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkRate(ip);
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  const settings = getSettings();
  if (settings.issue_api_enabled !== "true") {
    return NextResponse.json(
      { ok: false, error: "发卡自动领码 API 未启用" },
      { status: 403 }
    );
  }
  const secret = (settings.issue_api_secret || "").trim();
  if (secret.length < 12) {
    return NextResponse.json(
      { ok: false, error: "服务端未配置有效的发卡 API 密钥（至少 12 位）" },
      { status: 503 }
    );
  }

  const authHeader = (req.headers.get("authorization") || "").trim();
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const apiKey = (req.headers.get("x-api-key") || "").trim() || bearer;
  if (!apiKey || !safeEqual(apiKey, secret)) {
    return NextResponse.json(
      { ok: false, error: "API 密钥无效" },
      { status: 401 }
    );
  }

  let body: {
    projectId?: string;
    count?: number;
    orderNo?: string;
    channel?: string;
    autoGenerate?: boolean;
    prefix?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }

  const projectId = String(body.projectId ?? "").trim();
  const count = Math.min(Math.max(Math.floor(Number(body.count ?? 1) || 1), 1), 20);
  const orderNo = String(body.orderNo ?? "").trim().slice(0, 80);
  const channel = String(body.channel ?? "api").trim().slice(0, 32) || "api";
  const autoGenerate = Boolean(body.autoGenerate);
  const prefix = String(body.prefix ?? "CN").trim().toUpperCase().slice(0, 12) || "CN";

  if (!projectId) {
    return NextResponse.json({ ok: false, error: "缺少 projectId" }, { status: 400 });
  }

  const db = getDb();
  const isAny = projectId === "*";
  if (!isAny) {
    const proj = db
      .prepare("SELECT id, title, status, deleted_at FROM projects WHERE id = ?")
      .get(projectId) as
      | { id: string; title: string; status: string; deleted_at: string | null }
      | undefined;
    if (!proj || proj.deleted_at) {
      return NextResponse.json({ ok: false, error: "项目不存在" }, { status: 404 });
    }
    if (proj.status !== "published") {
      return NextResponse.json(
        { ok: false, error: "项目未上架，暂不支持自动发码" },
        { status: 409 }
      );
    }
  }

  const base = getSiteUrl(req.nextUrl.origin);

  const issueTag = orderNo ? `[API:${channel}:${orderNo}]` : `[API:${channel}]`;

  const result = db.transaction(
    ():
      | { ok: true; codes: string[]; idempotent: boolean }
      | { ok: false; available: number } => {
      // 幂等检查放在事务内首位，避免并发重试导致重复发码
      if (orderNo) {
        const existing = db
          .prepare(
            "SELECT code FROM redeem_codes WHERE issued_order_no = ? ORDER BY id ASC"
          )
          .all(orderNo) as Array<{ code: string }>;
        if (existing.length > 0) {
          return { ok: true, codes: existing.map((r) => r.code), idempotent: true };
        }
      }

      // 优先领取未发出（issued_order_no IS NULL）、未使用、未过期且类型匹配的存量码
      const targetCodeType = isAny ? "any" : "single";
      const picked = db
        .prepare(
          `SELECT id, code, note
             FROM redeem_codes
            WHERE project_id = ?
              AND COALESCE(code_type, 'single') = ?
              AND status = 'unused'
              AND issued_order_no IS NULL
              AND (expires_at IS NULL OR expires_at > datetime('now','localtime'))
            ORDER BY id ASC
            LIMIT ?`
        )
        .all(projectId, targetCodeType, count) as Array<{ id: number; code: string; note: string | null }>;

      const codes: string[] = [];
      const markStmt = db.prepare(
        "UPDATE redeem_codes SET issued_order_no = ?, note = ? WHERE id = ?"
      );
      for (const r of picked) {
        const nextNote = r.note ? `${r.note} ${issueTag}`.slice(0, 100) : issueTag;
        markStmt.run(orderNo || `api-${Date.now()}-${r.id}`, nextNote, r.id);
        codes.push(r.code);
      }

      const deficit = count - codes.length;
      if (deficit > 0) {
        if (!autoGenerate) {
          // 触发事务回滚
          throw Object.assign(new Error("OUT_OF_STOCK"), { available: codes.length });
        }
        const insertStmt = db.prepare(
          `INSERT OR IGNORE INTO redeem_codes
             (code, project_id, code_type, note, issued_order_no)
           VALUES (?, ?, ?, ?, ?)`
        );
        let attempts = 0;
        while (codes.length < count && attempts < deficit * 5) {
          attempts += 1;
          const code = `${prefix}-${randomSegment()}-${randomSegment()}-${randomSegment()}`;
          const info = insertStmt.run(
            code,
            projectId,
            isAny ? "any" : "single",
            issueTag,
            orderNo || `api-${Date.now()}-${attempts}`
          );
          if (info.changes > 0) codes.push(code);
        }
      }
      return { ok: true, codes, idempotent: false };
    }
  );

  try {
    const out = result();
    if (!out.ok) {
      return NextResponse.json(
        { ok: false, error: "兑换码库存不足", available: out.available },
        { status: 409 }
      );
    }
    return NextResponse.json({
      ok: true,
      idempotent: out.idempotent,
      codes: out.codes,
      redeemLinks: out.codes.map(
        (c) => `${base}/redeem?code=${encodeURIComponent(c)}`
      ),
    });
  } catch (e) {
    const err = e as Error & { available?: number };
    if (err.message === "OUT_OF_STOCK") {
      return NextResponse.json(
        { ok: false, error: "兑换码库存不足", available: err.available ?? 0 },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "领码失败，请稍后重试" },
      { status: 500 }
    );
  }
}
