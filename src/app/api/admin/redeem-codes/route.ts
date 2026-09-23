import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin, unauthorized } from "@/lib/auth";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 200;

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return unauthorized();

  const db = getDb();
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  const status = req.nextUrl.searchParams.get("status") || "";
  const page = Math.max(Number(req.nextUrl.searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(
      Number(req.nextUrl.searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) ||
        DEFAULT_PAGE_SIZE,
      1
    ),
    MAX_PAGE_SIZE
  );

  let where = "WHERE 1=1";
  const args: string[] = [];
  if (projectId) {
    where += " AND c.project_id = ?";
    args.push(projectId);
  }
  if (status) {
    where += " AND c.status = ?";
    args.push(status);
  }

  const total = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM redeem_codes c ${where}`)
      .get(...args) as { c: number }
  ).c;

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

  return NextResponse.json({ codes: rows, total, page, pageSize });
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
  const session = await requireAdmin();
  if (!session) return unauthorized();

  let body: {
    mode?: string;
    projectId?: string;
    count?: number;
    prefix?: string;
    codes?: string[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const db = getDb();
  const mode = body.mode === "import" ? "import" : "generate";
  const projectId = String(body.projectId ?? "");
  const project = db
    .prepare("SELECT id FROM projects WHERE id = ?")
    .get(projectId) as { id: string } | undefined;
  if (!project) {
    return NextResponse.json({ error: "请选择有效的项目" }, { status: 400 });
  }

  const insert = db.prepare(
    "INSERT OR IGNORE INTO redeem_codes (code, project_id) VALUES (?, ?)"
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
        const r = insert.run(c, projectId);
        if (r.changes > 0) inserted += 1;
      }
    });
    t();
    logAdmin(
      session,
      "code.import",
      projectId,
      `导入 ${inserted} 条，跳过 ${codes.length - inserted} 条`,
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
      const r = insert.run(code, projectId);
      if (r.changes > 0) generated.push(code);
    }
  });
  t();
  logAdmin(
    session,
    "code.generate",
    projectId,
    `生成 ${generated.length} 条（前缀 ${prefix}）`,
    getClientIp(req)
  );
  return NextResponse.json({ ok: true, count: generated.length, codes: generated });
}
