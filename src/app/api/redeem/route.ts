import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import {
  getProjectForDeliveryAnyStatus,
  hasDelivery,
  resolveExpireDays,
  resolveMaxDownloads,
  type Project,
} from "@/lib/projects";
import { createGuardedLimiter, getClientIp } from "@/lib/rate-limit";
import { grantCookieName } from "@/lib/crypto";
import { isSecureRequest } from "@/lib/cookie-secure";
import { sendMail } from "@/lib/mailer";
import { getUserSession } from "@/lib/user-auth";
import {
  createGrant,
  findUserGrantForProject,
  checkGrantState,
  type GrantRow,
} from "@/lib/grants";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";

// 防暴力破解：同一 IP 每分钟 10 次；全站兜底每分钟 300 次
// （兑换码是短字符串，必须挡住轮换 IP 的枚举）
const checkRate = createGuardedLimiter({
  perIpMax: 10,
  windowMs: 60 * 1000,
  globalMax: 300,
});

function isEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function siteBase(req: NextRequest): string {
  return getSiteUrl(req.nextUrl.origin);
}

// 交付内容的对外呈现：不再直接回显裸网盘地址，而是签发限时下载凭证（支持多站内文件 + 多外链渠道）
function deliveryPayload(
  project: Project | undefined,
  grant: GrantRow | null,
  base: string
) {
  if (!project) return null;
  const files = (project.deliveryFiles ?? []).map((f, i) => ({
    label: f.label,
    size: f.size,
    downloadUrl: grant
      ? `/api/download/${grant.token}?channel=file&index=${i}`
      : null,
  }));
  const links = (project.deliveryLinks ?? []).map((l, i) => ({
    label: l.label,
    code: l.code ?? null,
    note: l.note ?? null,
    downloadUrl: grant
      ? `/api/download/${grant.token}?channel=link&index=${i}`
      : null,
  }));
  return {
    configured: hasDelivery(project),
    hosted: files.length > 0,
    files,
    links,
    code: project.deliveryCode ?? null,
    note: project.deliveryNote ?? null,
    downloadUrl: grant ? `/api/download/${grant.token}` : null,
    downloadUrlAbsolute: grant ? `${base}/api/download/${grant.token}` : null,
    expiresAt: grant?.expires_at ?? null,
    maxDownloads: grant?.max_downloads ?? 0,
  };
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  const rl = checkRate(ip);
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, message: `尝试次数过多，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: { code?: string; email?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "请求格式错误" },
      { status: 400 }
    );
  }

  const code = String(body?.code ?? "").trim().toUpperCase();
  const email = String(body?.email ?? "").trim();
  if (!code) {
    return NextResponse.json(
      { ok: false, message: "请输入兑换码" },
      { status: 400 }
    );
  }
  if (email && !isEmail(email)) {
    return NextResponse.json(
      { ok: false, message: "邮箱格式不正确" },
      { status: 400 }
    );
  }

  const db = getDb();
  const base = siteBase(req);
  const user = await getUserSession();

  const row = db
    .prepare("SELECT * FROM redeem_codes WHERE code = ?")
    .get(code) as
    | { code: string; project_id: string; status: string; expires_at?: string | null }
    | undefined;

  const logRedeem = (projectId: string, result: "success" | "fail") => {
    db.prepare(
      "INSERT INTO redeem_logs (code, project_id, ip, email, result) VALUES (?, ?, ?, ?, ?)"
    ).run(code, projectId, ip, email || null, result);
  };

  if (!row) {
    logRedeem("", "fail");
    return NextResponse.json(
      { ok: false, message: "兑换码无效" },
      { status: 404 }
    );
  }

  // —— 已使用的兑换码：登录用户若已持有该项目凭证，友好放行 ——
  if (row.status !== "unused") {
    if (user) {
      const existing = findUserGrantForProject(user.id, row.project_id);
      if (existing) {
        // 已持有凭证 → 即使项目已下架，仍保障已购老用户找回交付内容（含提取码/说明）
        const project = getProjectForDeliveryAnyStatus(row.project_id);
        const state = checkGrantState(existing);
        return NextResponse.json({
          ok: true,
          alreadyOwned: true,
          message: state.ok
            ? `你此前已兑换过「${project?.title ?? "该项目"}」，可直接下载`
            : `你此前已兑换过，但当前凭证${state.message}`,
          projectId: row.project_id,
          projectTitle: project?.title ?? "未知项目",
          projectUrl:
            project?.status === "published"
              ? `/project/${row.project_id}`
              : null,
          delivery: state.ok
            ? deliveryPayload(project, existing, base)
            : null,
          mailStatus: "none",
        });
      }
    }
    logRedeem(row.project_id, "fail");
    return NextResponse.json(
      {
        ok: false,
        message: user
          ? "兑换码已使用或已失效。若这是你的订单，请确认兑换时使用的账号。"
          : "兑换码已使用或已失效。如果你此前兑换过，登录后可在「我的兑换」中找回。",
      },
      { status: 409 }
    );
  }

  // —— 兑换码自身已过期校验 ——
  if (row.status === "unused" && row.expires_at) {
    const nowLocal = (() => {
      const d = new Date();
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    })();
    if (row.expires_at <= nowLocal) {
      logRedeem(row.project_id, "fail");
      return NextResponse.json(
        { ok: false, message: `该兑换码已于 ${row.expires_at} 过期，无法核销` },
        { status: 410 }
      );
    }
  }

  // —— 项目状态校验：下架 / 不存在的项目禁止核销，绝不扣码 ——
  const project = getProjectForDeliveryAnyStatus(row.project_id);
  if (!project) {
    logRedeem(row.project_id, "fail");
    return NextResponse.json(
      { ok: false, message: "对应项目不存在，无法兑换" },
      { status: 404 }
    );
  }
  if (project.status !== "published") {
    logRedeem(row.project_id, "fail");
    return NextResponse.json(
      { ok: false, message: "该项目已下架，暂不可兑换" },
      { status: 409 }
    );
  }

  // —— 核销 + 建凭证 + 写日志：三步要么全成，要么全不成 ——
  //
  // 中途失败（磁盘满、进程被杀）若不回滚，会出现「码已标记已用、
  // 用户却拿不到凭证」的资损，且用户无法自行重试。
  //
  // UPDATE 带 status='unused' 条件并检查 changes：即使将来改成多进程，
  // 也只有一个请求能拿到 changes=1，其余视为已被抢先核销。
  const settings = getSettings();

  const commit = db.transaction((): GrantRow | null => {
    const res = db
      .prepare(
        `UPDATE redeem_codes
            SET status = 'used',
                redeemed_at = datetime('now','localtime'),
                redeemed_ip = ?
          WHERE code = ? AND status = 'unused'`
      )
      .run(ip, code);

    // 已被并发请求抢先核销
    if (res.changes === 0) return null;

    logRedeem(row.project_id, "success");

    return createGrant({
      projectId: row.project_id,
      userId: user?.id ?? null,
      code,
      expireDays: resolveExpireDays(
        project?.deliveryExpireDays,
        Number(settings.download_expire_days)
      ),
      maxDownloads: resolveMaxDownloads(
        project?.deliveryMaxDownloads,
        Number(settings.download_max_downloads)
      ),
      source: "redeem",
    });
  });

  const grant = commit();

  if (!grant) {
    // 极端并发下的兜底：码刚被别的请求核销掉
    logRedeem(row.project_id, "fail");
    return NextResponse.json(
      {
        ok: false,
        message: "兑换码已被使用，请确认是否重复提交。",
      },
      { status: 409 }
    );
  }

  // 仍然写 cookie，保证未登录用户也能在本机访问交付内容
  if (grant) {
    const cookieStore = await cookies();
    cookieStore.set(grantCookieName(row.project_id), grant.token, {
      httpOnly: true,
      // 按请求真实协议判定，避免 HTTP 部署下浏览器丢弃凭证 cookie
      secure: isSecureRequest(req),
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 3600,
    });
  }

  const downloadUrl = grant ? `/api/download/${grant.token}` : null;
  const downloadUrlAbsolute = grant ? `${base}/api/download/${grant.token}` : null;

  // —— 邮件副本（支持多站内文件与多外链渠道）——
  const deliveryLines: string[] = [];
  if (project) {
    const files = project.deliveryFiles ?? [];
    const links = project.deliveryLinks ?? [];
    if (grant && files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        deliveryLines.push(
          `站内下载（${files[i].label}）：${base}/api/download/${grant.token}?channel=file&index=${i}`
        );
      }
    }
    if (grant && links.length > 0) {
      for (let i = 0; i < links.length; i++) {
        const l = links[i];
        const parts = [
          `${l.label}：${base}/api/download/${grant.token}?channel=link&index=${i}`,
        ];
        if (l.code) parts.push(`提取码：${l.code}`);
        if (l.note) parts.push(`说明：${l.note}`);
        deliveryLines.push(parts.join("  "));
      }
    }
    if (deliveryLines.length === 0 && downloadUrlAbsolute) {
      deliveryLines.push(`下载地址（限时有效）：${downloadUrlAbsolute}`);
      if (project.deliveryCode) deliveryLines.push(`提取码：${project.deliveryCode}`);
    }
    if (project.deliveryNote) deliveryLines.push(`通用说明：${project.deliveryNote}`);
    if (grant?.expires_at) deliveryLines.push(`链接有效期至：${grant.expires_at}`);
    if (grant && grant.max_downloads > 0)
      deliveryLines.push(`下载次数上限：${grant.max_downloads} 次（所有渠道共用）`);
  }

  let mailStatus: "sent" | "failed" | "skipped" | "none" = "none";
  if (email && project) {
    mailStatus = await sendMail({
      to: email,
      subject: `【${settings.site_name}】兑换成功：${project.title}`,
      text: [
        `你已成功兑换「${project.title}」。`,
        "",
        deliveryLines.length > 0
          ? deliveryLines.join("\n")
          : "该项目暂未配置在线交付内容，请联系管理员。",
        "",
        `兑换码：${code}`,
        user
          ? `跨设备查看：${base}/account`
          : `提示：注册账号后可跨设备查看，不怕清缓存丢失。${base}/register`,
        "",
        "本邮件由系统自动发送，请勿直接回复。",
      ].join("\n"),
    });
  }

  // —— 通知管理员（配置了通知邮箱才发）——
  if (settings.notify_email) {
    await sendMail({
      to: settings.notify_email,
      subject: `【${settings.site_name}】新兑换：${project?.title ?? row.project_id}`,
      text: [
        `项目：${project?.title ?? row.project_id}`,
        `兑换码：${code}`,
        `用户：${user ? `${user.email}（ID ${user.id}）` : "未登录访客"}`,
        `IP：${ip || "未知"}`,
        `时间：${new Date().toLocaleString("zh-CN")}`,
      ].join("\n"),
    });
  }

  return NextResponse.json({
    ok: true,
    message:
      mailStatus === "sent"
        ? "兑换成功，交付信息已发送至你的邮箱"
        : "兑换成功",
    projectId: row.project_id,
    projectTitle: project?.title ?? "未知项目",
    projectUrl: `/project/${row.project_id}`,
    downloadUrl,
    granted: true,
    delivery: deliveryPayload(project, grant, base),
    mailStatus,
    boundToAccount: Boolean(user),
  });
}
