import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireOperator } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import { appendDateRange } from "@/lib/date-filter";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

export async function GET(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  const db = getDb();
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  const status = req.nextUrl.searchParams.get("status") || "";
  const issued = req.nextUrl.searchParams.get("issued") || "";
  const codeType = (req.nextUrl.searchParams.get("codeType") || "").trim();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(
      Number(req.nextUrl.searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) ||
        DEFAULT_PAGE_SIZE,
      1
    ),
    MAX_PAGE_SIZE
  );

  let baseWhere = "WHERE 1=1";
  const baseArgs: Array<string | number> = [];
  if (projectId) {
    baseWhere +=
      " AND (c.project_id = ? OR (c.code_type = 'bundle' AND c.bundle_project_ids LIKE ?))";
    baseArgs.push(projectId, `%"${projectId}"%`);
  }
  if (issued === "unissued") {
    baseWhere += " AND c.issued_order_no IS NULL";
  } else if (issued === "issued") {
    baseWhere += " AND c.issued_order_no IS NOT NULL";
  }
  if (codeType === "single" || codeType === "bundle" || codeType === "any") {
    baseWhere += " AND COALESCE(c.code_type, 'single') = ?";
    baseArgs.push(codeType);
  }
  if (q) {
    baseWhere +=
      " AND (c.code LIKE ? OR p.title LIKE ? OR c.note LIKE ? OR c.issued_order_no LIKE ?)";
    baseArgs.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  baseWhere = appendDateRange(baseWhere, baseArgs, "c.created_at", req.nextUrl.searchParams);

  let where = baseWhere;
  const args = [...baseArgs];
  if (status) {
    where += " AND c.status = ?";
    args.push(status);
  }

  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM redeem_codes c LEFT JOIN projects p ON p.id = c.project_id ${where}`
      )
      .get(...args) as { c: number }
  ).c;

  // 状态汇总（跟随项目与搜索条件，但不受 status 筛选影响，方便顶部统计卡点击切换）
  const summary = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN c.status = 'unused' THEN 1 ELSE 0 END), 0) AS unused,
              COALESCE(SUM(CASE WHEN c.status = 'used' THEN 1 ELSE 0 END), 0) AS used,
              COALESCE(SUM(CASE WHEN c.status = 'disabled' THEN 1 ELSE 0 END), 0) AS disabled
         FROM redeem_codes c
         LEFT JOIN projects p ON p.id = c.project_id
        ${baseWhere}`
    )
    .get(...baseArgs) as {
    total: number;
    unused: number;
    used: number;
    disabled: number;
  };

  const rows = db
    .prepare(
      `SELECT c.*, p.title AS project_title
       FROM redeem_codes c
       LEFT JOIN projects p ON p.id = c.project_id
       ${where}
       ORDER BY c.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return NextResponse.json({ codes: rows, total, page, pageSize, summary });
}

// 生成随机兑换码（去掉易混淆字符 0/O/1/I）
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomSegment(len = 4): string {
  let s = "";
  for (let i = 0; i < len; i++) {
    // 兑换码是钱等价物，必须用 CSPRNG，不能用 Math.random
    s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  }
  return s;
}
function randomCode(prefix: string): string {
  return `${prefix}-${randomSegment()}-${randomSegment()}-${randomSegment()}`;
}

export async function POST(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: {
    mode?: string;
    codeType?: string;
    projectId?: string;
    bundleProjectIds?: string[];
    count?: number;
    prefix?: string;
    codes?: string[];
    note?: string;
    expiresAt?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const mode = body.mode === "import" ? "import" : "generate";
  const codeType: "single" | "bundle" | "any" =
    body.codeType === "bundle"
      ? "bundle"
      : body.codeType === "any"
        ? "any"
        : "single";

  let projectId = String(body.projectId ?? "").trim();
  let bundleIdsJson: string | null = null;

  if (codeType === "any") {
    projectId = "*";
  } else if (codeType === "bundle") {
    const rawIds = Array.isArray(body.bundleProjectIds)
      ? Array.from(
          new Set(
            body.bundleProjectIds.map((x) => String(x ?? "").trim()).filter(Boolean)
          )
        )
      : [];
    if (rawIds.length < 2) {
      return NextResponse.json(
        { error: "套餐合集码请至少选择 2 个项目" },
        { status: 400 }
      );
    }
    const placeholders = rawIds.map(() => "?").join(",");
    const found = db
      .prepare(`SELECT id FROM projects WHERE id IN (${placeholders}) AND deleted_at IS NULL`)
      .all(...rawIds) as Array<{ id: string }>;
    if (found.length !== rawIds.length) {
      return NextResponse.json({ error: "套餐中包含不存在的项目" }, { status: 400 });
    }
    projectId = rawIds[0];
    bundleIdsJson = JSON.stringify(rawIds);
  } else {
    const project = db
      .prepare("SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL")
      .get(projectId) as { id: string } | undefined;
    if (!project) {
      return NextResponse.json({ error: "请选择有效的项目" }, { status: 400 });
    }
  }

  const note = String(body.note ?? "").trim().slice(0, 100) || null;
  const rawExp = String(body.expiresAt ?? "").trim();
  let expiresAt: string | null = null;
  if (rawExp) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawExp)) {
      expiresAt = `${rawExp} 23:59:59`;
    } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(rawExp)) {
      expiresAt = rawExp.replace("T", " ").length === 16 ? `${rawExp.replace("T", " ")}:00` : rawExp.replace("T", " ");
    } else {
      return NextResponse.json(
        { error: "过期日期格式不正确（应为 YYYY-MM-DD）" },
        { status: 400 }
      );
    }
  }

  const insert = db.prepare(
    "INSERT OR IGNORE INTO redeem_codes (code, project_id, code_type, bundle_project_ids, note, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
  );

  if (mode === "import") {
    const codes = Array.isArray(body.codes)
      ? body.codes.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
      : [];
    if (codes.length === 0) {
      return NextResponse.json(
        { error: "请粘贴至少一个兑换码" },
        { status: 400 }
      );
    }
    let inserted = 0;
    const t = db.transaction(() => {
      for (const c of codes) {
        const r = insert.run(c, projectId, codeType, bundleIdsJson, note, expiresAt);
        if (r.changes > 0) inserted += 1;
      }
    });
    t();
    logAdmin(
      session,
      "code.import",
      projectId,
      `导入 ${inserted} 条（类型 ${codeType}），跳过 ${codes.length - inserted} 条${note ? `（备注：${note}）` : ""}`,
      getClientIp(req)
    );
    return NextResponse.json({
      ok: true,
      count: inserted,
      skipped: codes.length - inserted,
    });
  }

  // generate
  const count = Math.min(Math.max(Number(body.count ?? 1) || 1, 1), 500);
  const prefix = String(body.prefix ?? "CN").trim().toUpperCase() || "CN";
  const generated: string[] = [];
  const t = db.transaction(() => {
    for (let i = 0; i < count; i++) {
      const code = randomCode(prefix);
      const r = insert.run(code, projectId, codeType, bundleIdsJson, note, expiresAt);
      if (r.changes > 0) generated.push(code);
    }
  });
  t();
  logAdmin(
    session,
    "code.generate",
    projectId,
    `生成 ${generated.length} 条（类型 ${codeType}，前缀 ${prefix}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, count: generated.length, codes: generated });
}

function parseIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<number>();
  for (const item of raw) {
    const n = Number(item);
    if (Number.isInteger(n) && n > 0) unique.add(n);
  }
  return Array.from(unique).slice(0, 500);
}

/** 批量禁用 / 启用 / 修改备注 / 修改截止日期 */
export async function PATCH(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: {
    ids?: unknown;
    action?: string;
    note?: string | null;
    expiresAt?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ids = parseIds(body.ids);
  if (ids.length === 0) {
    return NextResponse.json({ error: "请选择至少一条兑换码" }, { status: 400 });
  }

  const action = body.action;
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");

  if (action === "set_note") {
    const note = String(body.note ?? "").trim().slice(0, 100) || null;
    const r = db
      .prepare(`UPDATE redeem_codes SET note = ? WHERE id IN (${placeholders})`)
      .run(note, ...ids);
    logAdmin(
      session,
      "code.bulk_note",
      `${ids.length} 条`,
      `批量修改备注为「${note ?? "（空）"}」，影响 ${r.changes} 条`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action === "set_expires") {
    const rawExp = String(body.expiresAt ?? "").trim();
    let expiresAt: string | null = null;
    if (rawExp) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawExp)) {
        expiresAt = `${rawExp} 23:59:59`;
      } else {
        return NextResponse.json(
          { error: "日期格式应为 YYYY-MM-DD（留空表示永不过期）" },
          { status: 400 }
        );
      }
    }
    const r = db
      .prepare(`UPDATE redeem_codes SET expires_at = ? WHERE id IN (${placeholders})`)
      .run(expiresAt, ...ids);
    logAdmin(
      session,
      "code.bulk_expires",
      `${ids.length} 条`,
      `批量设置截止时间为「${expiresAt ?? "永久"}」，影响 ${r.changes} 条`,
      getClientIp(req)
    );
    return NextResponse.json({ ok: true, affected: r.changes });
  }

  if (action !== "disable" && action !== "enable") {
    return NextResponse.json({ error: "未知批量操作" }, { status: 400 });
  }

  const nextStatus = action === "disable" ? "disabled" : "unused";
  const r =
    action === "disable"
      ? db
          .prepare(
            `UPDATE redeem_codes SET status = 'disabled' WHERE id IN (${placeholders}) AND status != 'used'`
          )
          .run(...ids)
      : db
          .prepare(
            `UPDATE redeem_codes SET status = 'unused' WHERE id IN (${placeholders}) AND status = 'disabled'`
          )
          .run(...ids);

  logAdmin(
    session,
    `code.bulk_${action}`,
    `${ids.length} 条`,
    `批量${action === "disable" ? "禁用" : "启用"}兑换码，实际影响 ${r.changes} 条（目标状态 ${nextStatus}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, affected: r.changes });
}

/** 批量删除兑换码 */
export async function DELETE(req: NextRequest) {
  const guard = await requireOperator();
  if ("error" in guard) return guard.error;
  const session = guard.session;

  let body: { ids?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ids = parseIds(body.ids);
  if (ids.length === 0) {
    return NextResponse.json({ error: "请选择至少一条兑换码" }, { status: 400 });
  }

  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const r = db
    .prepare(`DELETE FROM redeem_codes WHERE id IN (${placeholders})`)
    .run(...ids);

  logAdmin(
    session,
    "code.bulk_delete",
    `${ids.length} 条`,
    `批量删除兑换码，实际删除 ${r.changes} 条`,
    getClientIp(req),
    "warn"
  );
  return NextResponse.json({ ok: true, affected: r.changes });
}
