import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { getDb } from "@/lib/db";
import {
  checkGrantState,
  findGrantByToken,
  recordDownload,
  releaseDownload,
  tryConsumeDownload,
} from "@/lib/grants";
import { getClientIp } from "@/lib/rate-limit";

// 站内托管交付文件目录（不在 public 下，必须凭有效凭证才能取）
const STORAGE_DIR = process.env.APP_STORAGE_DIR
  ? path.resolve(process.env.APP_STORAGE_DIR)
  : path.join(process.cwd(), "storage");

const MIME_BY_EXT: Record<string, string> = {
  ".zip": "application/zip",
  ".rar": "application/vnd.rar",
  ".7z": "application/x-7z-compressed",
  ".tar": "application/x-tar",
  ".gz": "application/gzip",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".sql": "application/sql",
};

function errorPage(title: string, message: string, status: number) {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#faf7f4;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#2b2320">
  <div style="max-width:420px;padding:32px;text-align:center">
    <div style="font-size:40px">🔒</div>
    <h1 style="margin:16px 0 8px;font-size:20px">${esc(title)}</h1>
    <p style="margin:0;color:#6b625c;line-height:1.7;font-size:14px">${esc(message)}</p>
    <a href="/account" style="display:inline-block;margin-top:20px;padding:10px 18px;border-radius:10px;background:#e05c2a;color:#fff;text-decoration:none;font-size:14px;font-weight:600">前往我的兑换</a>
  </div>
</body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const ip = getClientIp(req);
  const ua = (req.headers.get("user-agent") || "").slice(0, 300) || null;

  const grant = findGrantByToken(token);
  if (!grant) {
    return errorPage("下载链接无效", "该下载链接不存在或已被删除。", 404);
  }

  const state = checkGrantState(grant);
  if (!state.ok) {
    recordDownload(grant, ip, ua, "denied");
    return errorPage(
      state.reason === "expired"
        ? "下载链接已过期"
        : state.reason === "revoked"
          ? "下载凭证已被撤销"
          : "下载次数已达上限",
      `${state.message}。如需继续获取，请联系站点管理员重新发放。`,
      state.reason === "expired" ? 410 : 403
    );
  }

  const db = getDb();
  const project = db
    .prepare("SELECT title, delivery_url, delivery_file FROM projects WHERE id = ?")
    .get(grant.project_id) as
    | { title: string; delivery_url: string | null; delivery_file: string | null }
    | undefined;

  if (!project) {
    return errorPage("项目不存在", "该项目已被删除。", 404);
  }

  // —— 方式一：站内托管文件（真实防护，文件路径不外泄）——
  if (project.delivery_file) {
    const abs = path.resolve(STORAGE_DIR, project.delivery_file);

    // 防目录穿越：用 path.relative 判定，比字符串前缀更严谨
    // （Windows 上 startsWith 大小写敏感而 NTFS 不敏感，极端情况会误判）
    const rel = path.relative(STORAGE_DIR, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return errorPage("文件路径非法", "请联系管理员检查交付配置。", 400);
    }
    if (!fs.existsSync(abs)) {
      return errorPage("文件缺失", "交付文件不存在，请联系管理员。", 404);
    }

    // 先原子占用名额再串流：并发下只有一个请求能占成功，限次才真正生效
    if (!tryConsumeDownload(grant)) {
      const fresh = findGrantByToken(token) ?? grant;
      const s = checkGrantState(fresh);
      recordDownload(fresh, ip, ua, "denied");
      return errorPage(
        s.ok ? "下载次数已达上限" : "无法下载",
        `${s.ok ? "下载次数已达上限" : s.message}。如需继续获取，请联系站点管理员重新发放。`,
        !s.ok && s.reason === "expired" ? 410 : 403
      );
    }

    recordDownload(grant, ip, ua, "success");

    const ext = path.extname(abs).toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? "application/octet-stream";

    let stat: fs.Stats;
    try {
      stat = fs.statSync(abs);
    } catch {
      // 文件在 existsSync 与 statSync 之间被删：回滚名额，返回友好错误
      releaseDownload(grant);
      return errorPage("文件缺失", "交付文件不存在，请联系管理员。", 404);
    }

    const downloadName = path.basename(abs).replace(/["\\\r\n]/g, "_");

    const nodeStream = fs.createReadStream(abs);
    // 流错误若不处理会成为未捕获异常；转为销毁响应
    const stream = Readable.toWeb(nodeStream) as unknown as ReadableStream;

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(stat.size),
        // filename* 用 UTF-8 编码，中文文件名不乱码
        "Content-Disposition": `attachment; filename="${encodeURIComponent(
          downloadName
        )}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  // —— 方式二：外部网盘 / 下载地址（记录后跳转）——
  if (project.delivery_url) {
    // 同样先占名额：否则「限次 1 次」的外链可被并发点开多次
    if (!tryConsumeDownload(grant)) {
      const fresh = findGrantByToken(token) ?? grant;
      const s = checkGrantState(fresh);
      recordDownload(fresh, ip, ua, "denied");
      return errorPage(
        s.ok ? "下载次数已达上限" : "无法下载",
        `${s.ok ? "下载次数已达上限" : s.message}。如需继续获取，请联系站点管理员重新发放。`,
        !s.ok && s.reason === "expired" ? 410 : 403
      );
    }
    recordDownload(grant, ip, ua, "success");
    return NextResponse.redirect(project.delivery_url, {
      status: 302,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  return errorPage("交付内容待补充", "管理员尚未为该配置下载内容。", 404);
}
