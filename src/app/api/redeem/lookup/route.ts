import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { checkGrantState, type GrantRow } from "@/lib/grants";
import { getProjectForDeliveryAnyStatus } from "@/lib/projects";
import { getSiteUrl } from "@/lib/site-url";
import { isValidEmail, normalizeEmail } from "@/lib/users";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { isIpBlocked } from "@/lib/ip-block";

// 严格限流：防止暴力猜测订单号或兑换码+邮箱组合
const checkRate = createGuardedLimiter({
  perIpMax: 10,
  windowMs: 60 * 1000,
  globalMax: 200,
});

/**
 * 买家自助查单 / 找回下载入口（无需登录）：
 * - mode = "code_email": 凭「已核销兑换码 + 兑换时填写的邮箱」找回有效下载链接（兼容套餐多项目）
 * - mode = "order":      凭「外部发卡订单号（>=8位）」查询对应兑换码与一键兑换入口
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (isIpBlocked(ip)) {
    return NextResponse.json({ ok: false, error: "当前 IP 已被限制访问" }, { status: 403 });
  }
  const rl = checkRate(ip);
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, error: `查询过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { mode?: string; code?: string; email?: string; orderNo?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const base = getSiteUrl(req.nextUrl.origin);

  if (body.mode === "order") {
    const orderNo = String(body.orderNo ?? "").trim();
    if (orderNo.length < 8 || orderNo.length > 80) {
      return NextResponse.json(
        { ok: false, error: "请输入完整的外部发卡订单号（至少 8 位）" },
        { status: 400 }
      );
    }

    const rows = db
      .prepare(
        `SELECT c.code, c.status, c.code_type, c.project_id, c.expires_at, p.title AS project_title
           FROM redeem_codes c
           LEFT JOIN projects p ON p.id = c.project_id
          WHERE c.issued_order_no = ?
          ORDER BY c.id ASC
          LIMIT 20`
      )
      .all(orderNo) as Array<{
      code: string;
      status: string;
      code_type: string;
      project_id: string;
      expires_at: string | null;
      project_title: string | null;
    }>;

    if (rows.length === 0) {
      return NextResponse.json(
        { ok: false, error: "未查到该订单号对应的发卡记录，请核对订单号或联系客服。" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      mode: "order",
      orders: rows.map((r) => ({
        code: r.code,
        status: r.status,
        projectTitle:
          r.project_id === "*" ? "全站通兑（任选项目）" : r.project_title || r.project_id,
        expiresAt: r.expires_at,
        redeemUrl:
          r.status === "unused"
            ? `${base}/redeem?code=${encodeURIComponent(r.code)}`
            : null,
      })),
    });
  }

  // 默认 mode = "code_email"：凭兑换码 + 邮箱找回下载凭证
  const code = String(body.code ?? "").trim().toUpperCase();
  const email = normalizeEmail(body.email);
  if (!code || !isValidEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "请输入兑换码以及兑换时填写的邮箱地址" },
      { status: 400 }
    );
  }

  const grants = db
    .prepare(
      `SELECT g.*
         FROM access_grants g
         LEFT JOIN users u ON u.id = g.user_id
        WHERE g.code = ?
          AND (LOWER(g.email) = ? OR LOWER(u.email) = ?)
        ORDER BY g.id ASC`
    )
    .all(code, email, email) as GrantRow[];

  if (grants.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "未找到匹配的兑换凭证，请确认兑换码与邮箱一致（若兑换时未填邮箱，请登录账号或联系客服）。",
      },
      { status: 404 }
    );
  }

  const items = grants.map((g) => {
    const project = getProjectForDeliveryAnyStatus(g.project_id);
    const state = checkGrantState(g, { ignoreDownloadLimit: true });
    const files = (project?.deliveryFiles ?? []).map((f, idx) => ({
      label: f.label,
      size: f.size,
      downloadUrl: state.ok
        ? `${base}/api/download/${g.token}?channel=file&index=${idx}`
        : null,
    }));
    const links = (project?.deliveryLinks ?? []).map((l, idx) => ({
      label: l.label,
      code: state.ok ? (l.code ?? null) : null,
      note: state.ok ? (l.note ?? null) : null,
      downloadUrl: state.ok
        ? `${base}/api/download/${g.token}?channel=link&index=${idx}`
        : null,
    }));
    return {
      projectId: g.project_id,
      projectTitle: project?.title ?? g.project_id,
      valid: state.ok,
      stateMessage: state.ok ? "有效" : state.message,
      expiresAt: g.expires_at,
      maxDownloads: g.max_downloads,
      files,
      links,
      note: state.ok ? (project?.deliveryNote ?? null) : null,
      renewUrl: !state.ok && state.reason !== "revoked" ? `/account?renew=${g.token}` : null,
    };
  });

  return NextResponse.json({
    ok: true,
    mode: "code_email",
    items,
  });
}
