import { noteAccess } from "@/lib/observability/request-context";
import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { getDb } from "@/lib/db";
import {
  normalizeDeliveryFiles,
  normalizeDeliveryLinks,
} from "@/lib/delivery";
import {
  checkGrantState,
  findGrantByToken,
  getItemDownloadRecord,
  recordDownload,
  releaseItemDownload,
  tryConsumeItemDownload,
  type GrantRow,
} from "@/lib/grants";
import { getClientIp } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import {
  acquireDownloadSlot,
  isIpBlocked,
  releaseDownloadSlot,
} from "@/lib/ip-block";

import { STORAGE_ROOT } from "@/lib/storage-paths";

// 站内托管交付文件目录（不在 public 下，必须凭有效凭证才能取）
const STORAGE_DIR = STORAGE_ROOT;

// 断点续传/多线程分片下载的免重复扣次窗口（2 小时）
const RESUME_GRACE_MS = 2 * 60 * 60 * 1000;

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

/** 优先使用管理员填写的展示名 + 原扩展名，回退到去时间戳前缀的存储文件名 */
function resolveDownloadFilename(label: string | undefined, absPath: string): string {
  const ext = path.extname(absPath);
  const cleanLabel = (label ?? "")
    .trim()
    .replace(/["\\/\r\n:*?<>|]/g, "_")
    .slice(0, 100);
  if (cleanLabel) {
    if (ext && !cleanLabel.toLowerCase().endsWith(ext.toLowerCase())) {
      return `${cleanLabel}${ext}`;
    }
    return cleanLabel;
  }
  return path
    .basename(absPath)
    .replace(/^\d{10,}-/, "")
    .replace(/["\\\r\n]/g, "_");
}

function errorPage(
  title: string,
  message: string,
  status: number,
  options?: { allowRenewalHint?: boolean; token?: string }
) {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  let contactHint = "";
  try {
    const s = getSettings();
    if (s.contact_text) {
      contactHint = s.contact_text;
    }
  } catch {
    // ignore
  }
  const renewBtn =
    options?.allowRenewalHint && options?.token
      ? `<a href="/account?renew=${encodeURIComponent(options.token)}" style="display:inline-block;margin-top:20px;margin-right:8px;padding:10px 18px;border-radius:10px;background:#e05c2a;color:#fff;text-decoration:none;font-size:14px;font-weight:600">申请续期 / 重置次数</a>`
      : "";
  const accountBtnStyle = renewBtn
    ? "display:inline-block;margin-top:20px;padding:10px 18px;border-radius:10px;border:1px solid #e5ddd5;background:#fff;color:#2b2320;text-decoration:none;font-size:14px;font-weight:600"
    : "display:inline-block;margin-top:20px;padding:10px 18px;border-radius:10px;background:#e05c2a;color:#fff;text-decoration:none;font-size:14px;font-weight:600";

  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#faf7f4;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#2b2320">
  <div style="max-width:440px;padding:32px;text-align:center">
    <div style="font-size:40px">🔒</div>
    <h1 style="margin:16px 0 8px;font-size:20px">${esc(title)}</h1>
    <p style="margin:0;color:#6b625c;line-height:1.7;font-size:14px">${esc(message)}</p>
    <div>
      ${renewBtn}
      <a href="/account" style="${accountBtnStyle}">前往我的兑换</a>
    </div>
    <p style="margin-top:16px;font-size:12px;color:#8c827a">
      ${contactHint ? `${esc(contactHint)} · ` : ""}<a href="/#custom" style="color:#e05c2a;text-decoration:underline">联系客服处理</a>
    </p>
  </div>
</body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export type ByteRange = { start: number; end: number };

/** 解析单个 HTTP Range 头（bytes=start-end / bytes=start- / bytes=-suffix） */
function parseRangeHeader(
  header: string | null,
  totalSize: number
): { kind: "none" } | { kind: "valid"; range: ByteRange } | { kind: "invalid" } {
  if (!header) return { kind: "none" };
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m) return { kind: "invalid" };
  const [, rawStart, rawEnd] = m;
  if (rawStart === "" && rawEnd === "") return { kind: "invalid" };
  if (totalSize <= 0) return { kind: "invalid" };

  let start: number;
  let end: number;
  if (rawStart === "") {
    // 后缀范围：bytes=-500
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return { kind: "invalid" };
    start = Math.max(totalSize - suffix, 0);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? totalSize - 1 : Number(rawEnd);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= totalSize ||
      end < start
    ) {
      return { kind: "invalid" };
    }
    end = Math.min(end, totalSize - 1);
  }
  return { kind: "valid", range: { start, end } };
}

const MAX_RESUME_SEGMENTS = 64;

type ResumeTracker = {
  windowStart: number;
  segments: number;
  bytes: number;
};

// 内存态记录续传窗口内的分片次数与字节数，防止通过 Range: bytes=1- 无限白嫖
const resumeTrackers = new Map<string, ResumeTracker>();

function consumeResumeAllowance(
  grantId: number,
  itemKey: string,
  ip: string | null,
  chunkBytes: number,
  fileSize: number
): boolean {
  const now = Date.now();
  // 定期清理过期桶
  if (resumeTrackers.size > 500) {
    for (const [k, v] of resumeTrackers) {
      if (now - v.windowStart > RESUME_GRACE_MS) resumeTrackers.delete(k);
    }
  }
  const key = `${grantId}:${itemKey}:${ip ?? "unknown"}`;
  const existing = resumeTrackers.get(key);
  const maxBytes = Math.max(fileSize * 2.5, 64 * 1024 * 1024);
  if (!existing || now - existing.windowStart > RESUME_GRACE_MS) {
    if (chunkBytes > maxBytes) return false;
    resumeTrackers.set(key, { windowStart: now, segments: 1, bytes: chunkBytes });
    return true;
  }
  if (existing.segments + 1 > MAX_RESUME_SEGMENTS) return false;
  if (existing.bytes + chunkBytes > maxBytes) return false;
  existing.segments += 1;
  existing.bytes += chunkBytes;
  return true;
}

/** 判断是否为最近一次合法下载的续传分片（非 0 起始字节、同 IP、未撤销未过期、在续传窗口且未超额度） */
function isValidContinuation(
  grant: GrantRow,
  itemKey: string,
  startByte: number,
  ip: string | null,
  chunkBytes: number,
  fileSize: number,
  consumeQuota = true
): boolean {
  if (startByte <= 0) return false;
  if (grant.revoked) return false;

  // 检查是否已过期
  const state = checkGrantState(grant, { ignoreDownloadLimit: true });
  if (!state.ok) return false;

  const itemRec = getItemDownloadRecord(grant.id, itemKey);
  if (!itemRec || !itemRec.last_download_at || itemRec.download_count <= 0) {
    return false;
  }
  const lastAt = itemRec.last_download_at;

  // SQLite localtime 格式 "YYYY-MM-DD HH:MM:SS" 转为本地 Date
  const lastMs = Date.parse(lastAt.replace(" ", "T"));
  if (!Number.isFinite(lastMs)) return false;
  if (Date.now() - lastMs > RESUME_GRACE_MS) return false;

  // 必须与最近一次成功下载来自同一 IP，防止拿到链接后换 IP 用 Range: bytes=1- 绕过限次
  if (ip) {
    const recent = getDb()
      .prepare(
        `SELECT ip FROM download_logs
          WHERE grant_id = ? AND result = 'success'
          ORDER BY id DESC LIMIT 1`
      )
      .get(grant.id) as { ip: string | null } | undefined;
    if (!recent || (recent.ip && recent.ip !== ip)) {
      return false;
    }
  }

  if (!consumeQuota) return true;
  return consumeResumeAllowance(grant.id, itemKey, ip, chunkBytes, fileSize);
}

function resolveHostedFile(deliveryFile: string): string | null {
  const abs = path.resolve(STORAGE_DIR, deliveryFile);
  const rel = path.relative(STORAGE_DIR, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return abs;
}

/** 供下载器探测文件大小与断点续传能力，不扣减下载次数 */
export async function HEAD(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const ip = getClientIp(req);
  if (isIpBlocked(ip)) return new NextResponse(null, { status: 403 });
  const grant = findGrantByToken(token);
  if (!grant) return new NextResponse(null, { status: 404 });

  const state = checkGrantState(grant, { ignoreDownloadLimit: true });
  if (!state.ok) {
    return new NextResponse(null, {
      status: state.reason === "expired" ? 410 : 403,
    });
  }

  const project = getDb()
    .prepare("SELECT delivery_file, delivery_files FROM projects WHERE id = ?")
    .get(grant.project_id) as
    | { delivery_file: string | null; delivery_files: string | null }
    | undefined;
  const files = normalizeDeliveryFiles(
    project?.delivery_files,
    project?.delivery_file
  );
  const idx = Math.max(0, Math.floor(Number(req.nextUrl.searchParams.get("index") ?? 0) || 0));
  const targetFile = files[idx];
  if (!targetFile) return new NextResponse(null, { status: 404 });

  const itemKey = `file:${targetFile.path}`;
  const itemRec = getItemDownloadRecord(grant.id, itemKey);
  if (
    grant.max_downloads > 0 &&
    (itemRec?.download_count ?? 0) >= grant.max_downloads &&
    !isValidContinuation(grant, itemKey, 1, ip, 0, 0, false)
  ) {
    return new NextResponse(null, { status: 403 });
  }

  const abs = resolveHostedFile(targetFile.path);
  if (!abs || !fs.existsSync(/*turbopackIgnore: true*/ abs))
    return new NextResponse(null, { status: 404 });

  const stat = fs.statSync(/*turbopackIgnore: true*/ abs);
  const ext = path.extname(abs).toLowerCase();
  const mime = MIME_BY_EXT[ext] ?? "application/octet-stream";
  const downloadName = resolveDownloadFilename(targetFile.label, abs);

  return new NextResponse(null, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(stat.size),
      "Accept-Ranges": "bytes",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(
        downloadName
      )}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const ip = getClientIp(req);
  const ua = (req.headers.get("user-agent") || "").slice(0, 300) || null;
  if (isIpBlocked(ip)) {
    return errorPage("访问受限", "当前 IP 已被管理员限制访问。", 403);
  }

  const grant = findGrantByToken(token);
  if (!grant) {
    return errorPage("下载链接无效", "该下载链接不存在或已被删除。", 404);
  }

  const db = getDb();
  const project = db
    .prepare(
      "SELECT title, delivery_url, delivery_code, delivery_file, delivery_files, delivery_links FROM projects WHERE id = ?"
    )
    .get(grant.project_id) as
    | {
        title: string;
        delivery_url: string | null;
        delivery_code: string | null;
        delivery_file: string | null;
        delivery_files: string | null;
        delivery_links: string | null;
      }
    | undefined;

  if (!project) {
    return errorPage("项目不存在", "该项目已被删除。", 404);
  }

  const files = normalizeDeliveryFiles(
    project.delivery_files,
    project.delivery_file
  );
  const links = normalizeDeliveryLinks(
    project.delivery_links,
    project.delivery_url,
    project.delivery_code
  );

  // 多渠道路由：
  //   ?channel=file&index=N -> 指定站内托管文件
  //   ?channel=link&index=N -> 指定外链网盘渠道
  //   省略 channel -> 兼容历史链接（优先站内首文件，其次首条外链）
  const channel = req.nextUrl.searchParams.get("channel") || "";
  const idx = Math.max(
    0,
    Math.floor(Number(req.nextUrl.searchParams.get("index") ?? 0) || 0)
  );

  const selectedFile =
    channel === "link"
      ? undefined
      : channel === "file"
        ? files[idx]
        : files[0];
  const selectedLink =
    channel === "file"
      ? undefined
      : channel === "link"
        ? links[idx]
        : selectedFile
          ? undefined
          : links[0];

  if (channel === "file" && !selectedFile) {
    return errorPage("文件不存在", "请求的交付文件不存在或已被移除。", 404);
  }
  if (channel === "link" && !selectedLink) {
    return errorPage("外链渠道不存在", "请求的网盘渠道不存在或已被移除。", 404);
  }

  // —— 方式一：站内托管文件（支持 HTTP Range 断点续传，文件路径不外泄）——
  if (selectedFile) {
    const abs = resolveHostedFile(selectedFile.path);
    if (!abs) {
      return errorPage("文件路径非法", "请联系管理员检查交付配置。", 400);
    }
    if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) {
      return errorPage("文件缺失", "交付文件不存在，请联系管理员。", 404);
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(/*turbopackIgnore: true*/ abs);
    } catch {
      return errorPage("文件缺失", "交付文件不存在，请联系管理员。", 404);
    }

    const parsedRange = parseRangeHeader(req.headers.get("range"), stat.size);
    if (parsedRange.kind === "invalid") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${stat.size}`,
          "Accept-Ranges": "bytes",
        },
      });
    }

    const itemKey = `file:${selectedFile.path}`;
    const isContinuation =
      parsedRange.kind === "valid" &&
      isValidContinuation(
        grant,
        itemKey,
        parsedRange.range.start,
        ip,
        parsedRange.range.end - parsedRange.range.start + 1,
        stat.size
      );

    if (!isContinuation) {
      // 先原子占用该文件的下载名额再串流（多文件独立计次，并发安全）
      const consumed = tryConsumeItemDownload(grant, itemKey);
      if (!consumed.ok) {
        recordDownload(grant, ip, ua, "denied", {
          channel: "file",
          itemLabel: selectedFile.label,
        });
        return errorPage(
          consumed.reason === "expired"
            ? "下载链接已过期"
            : consumed.reason === "revoked"
              ? "下载凭证已被撤销"
              : "下载次数已达上限",
          `${consumed.message}。如需继续获取，可在线提交续期申请或联系站点管理员。`,
          consumed.reason === "expired" ? 410 : 403,
          { allowRenewalHint: consumed.reason !== "revoked", token }
        );
      }
      recordDownload(grant, ip, ua, "success", {
        channel: "file",
        itemLabel: selectedFile.label,
      });
    }

    const ext = path.extname(abs).toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? "application/octet-stream";
    const downloadName = resolveDownloadFilename(selectedFile.label, abs);

    if (!acquireDownloadSlot(ip)) {
      if (!isContinuation) releaseItemDownload(grant, itemKey);
      return errorPage(
        "并发下载过多",
        "当前网络同时进行的下载连接过多（上限 4 个），请稍后再试或关闭多线程下载器。",
        429
      );
    }

    let slotReleased = false;
    const freeSlot = () => {
      if (!slotReleased) {
        slotReleased = true;
        releaseDownloadSlot(ip);
      }
    };

    try {
      if (parsedRange.kind === "valid") {
        const { start, end } = parsedRange.range;
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(/*turbopackIgnore: true*/ abs, {
          start,
          end,
        });
        nodeStream.once("close", freeSlot);
        nodeStream.once("error", freeSlot);
        const stream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
        noteAccess(req.headers.get("x-request-id"), { action: "partial", projects: [grant.project_id] });
        return new NextResponse(stream, {
          status: 206,
          headers: {
            "Content-Type": mime,
            "Content-Length": String(chunkSize),
            "Content-Range": `bytes ${start}-${end}/${stat.size}`,
            "Accept-Ranges": "bytes",
            "Content-Disposition": `attachment; filename="${encodeURIComponent(
              downloadName
            )}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
            "Cache-Control": "private, no-store",
          },
        });
      }

      const nodeStream = fs.createReadStream(/*turbopackIgnore: true*/ abs);
      nodeStream.once("close", freeSlot);
      nodeStream.once("error", freeSlot);
      const stream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
      noteAccess(req.headers.get("x-request-id"), { action: "download", projects: [grant.project_id] });
      return new NextResponse(stream, {
        status: 200,
        headers: {
          "Content-Type": mime,
          "Content-Length": String(stat.size),
          "Accept-Ranges": "bytes",
          // filename* 用 UTF-8 编码，中文文件名不乱码
          "Content-Disposition": `attachment; filename="${encodeURIComponent(
            downloadName
          )}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch {
      freeSlot();
      if (!isContinuation) releaseItemDownload(grant, itemKey);
      return errorPage("文件读取失败", "交付文件暂时不可读，请稍后重试。", 500);
    }
  }

  // —— 方式二：外部网盘 / 下载地址（记录后跳转）——
  if (selectedLink) {
    const itemKey = `link:${selectedLink.url}`;
    const consumed = tryConsumeItemDownload(grant, itemKey);
    if (!consumed.ok) {
      recordDownload(grant, ip, ua, "denied", {
        channel: "link",
        itemLabel: selectedLink.label,
      });
      return errorPage(
        consumed.reason === "expired"
          ? "下载链接已过期"
          : consumed.reason === "revoked"
            ? "下载凭证已被撤销"
            : "下载次数已达上限",
        `${consumed.message}。如需继续获取，可在线提交续期申请或联系站点管理员。`,
        consumed.reason === "expired" ? 410 : 403,
        { allowRenewalHint: consumed.reason !== "revoked", token }
      );
    }
    recordDownload(grant, ip, ua, "success", {
      channel: "link",
      itemLabel: selectedLink.label,
    });
    noteAccess(req.headers.get("x-request-id"), { action: "redirect", projects: [grant.project_id] });
    return NextResponse.redirect(selectedLink.url, {
      status: 302,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  return errorPage("交付内容待补充", "管理员尚未为该项目配置下载内容。", 404);
}
