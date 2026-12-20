import { noteAccess } from "@/lib/observability/request-context";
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
import { isIpBlocked } from "@/lib/ip-block";
import { grantCookieName } from "@/lib/crypto";
import { isSecureRequest } from "@/lib/cookie-secure";
import { sendMail } from "@/lib/mailer";
import { getUserSession } from "@/lib/user-auth";
import {
  createGrant,
  findUserGrantForProject,
  checkGrantState,
  claimGrantByCode,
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
  if (isIpBlocked(ip)) {
    return NextResponse.json(
      { ok: false, message: "当前 IP 已被限制访问，如有疑问请联系管理员" },
      { status: 403 }
    );
  }

  const rl = checkRate(ip);
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, message: `尝试次数过多，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429 }
    );
  }

  let body: {
    code?: string;
    email?: string;
    confirmDuplicate?: boolean;
    selectedProjectId?: string;
  };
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
    | {
        code: string;
        project_id: string;
        code_type?: string;
        bundle_project_ids?: string | null;
        status: string;
        expires_at?: string | null;
      }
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

  // —— 已使用的兑换码：登录用户若已持有该码对应的凭证（或该码为未绑定访客凭证则自动认领），友好放行 ——
  if (row.status !== "unused") {
    if (user) {
      let ownedByCode = db
        .prepare(
          `SELECT * FROM access_grants
            WHERE user_id = ? AND code = ?
            ORDER BY id ASC`
        )
        .all(user.id, code) as GrantRow[];

      let justClaimed = false;
      if (ownedByCode.length === 0) {
        const claimRes = claimGrantByCode(user.id, code);
        if (claimRes.ok && (claimRes.claimedCount ?? 0) > 0) {
          justClaimed = true;
          ownedByCode = db
            .prepare(
              `SELECT * FROM access_grants
                WHERE user_id = ? AND code = ?
                ORDER BY id ASC`
            )
            .all(user.id, code) as GrantRow[];
        }
      }

      if (ownedByCode.length > 1 || (row.code_type === "bundle" && ownedByCode.length > 0)) {
        const bundleItems = ownedByCode.map((g) => {
          const project = getProjectForDeliveryAnyStatus(g.project_id);
          const st = checkGrantState(g, { ignoreDownloadLimit: true });
          return {
            projectId: g.project_id,
            projectTitle: project?.title ?? g.project_id,
            projectUrl:
              project?.status === "published" ? `/project/${g.project_id}` : "/account",
            delivery: st.ok ? deliveryPayload(project, g, base) : null,
          };
        });
        const validCount = bundleItems.filter((item) => Boolean(item.delivery)).length;
        const invalidCount = bundleItems.length - validCount;
        const bundleMessage = justClaimed
          ? validCount === 0
            ? `已将该历史套餐兑换码（共 ${bundleItems.length} 个项目）认领绑定到你的账号，但当前凭证均已失效`
            : invalidCount > 0
              ? `已将该历史套餐兑换码（共 ${bundleItems.length} 个项目）认领绑定到你的账号，其中 ${validCount} 个可直接下载，${invalidCount} 个凭证已失效`
              : `已将该历史套餐兑换码（共 ${bundleItems.length} 个项目）认领绑定到你的账号，可直接下载`
          : validCount === 0
            ? `你此前已兑换过该套餐码（共 ${bundleItems.length} 个项目），但当前凭证均已失效`
            : invalidCount > 0
              ? `你此前已兑换过该套餐码（共 ${bundleItems.length} 个项目，${validCount} 个可直接下载，${invalidCount} 个凭证已失效）`
              : `你此前已兑换过该套餐码（共 ${bundleItems.length} 个项目），可直接下载`;
        return NextResponse.json({
          ok: true,
          alreadyOwned: true,
          isBundle: true,
          message: bundleMessage,
          bundleItems,
          boundToAccount: true,
          mailStatus: "none",
        });
      }

      const existing =
        ownedByCode[0] ?? findUserGrantForProject(user.id, row.project_id);
      if (existing) {
        // 已持有凭证 → 即使项目已下架，仍保障已购老用户找回交付内容（含提取码/说明）
        const project = getProjectForDeliveryAnyStatus(existing.project_id);
        const state = checkGrantState(existing, { ignoreDownloadLimit: true });
        return NextResponse.json({
          ok: true,
          alreadyOwned: true,
          message: justClaimed
            ? state.ok
              ? `已将该历史兑换码认领绑定到你的账号（「${project?.title ?? "该项目"}」），可直接下载`
              : `已将该历史兑换码认领绑定到你的账号，但当前凭证${state.message}`
            : state.ok
              ? `你此前已兑换过「${project?.title ?? "该项目"}」，可直接下载`
              : `你此前已兑换过，但当前凭证${state.message}`,
          projectId: existing.project_id,
          projectTitle: project?.title ?? "未知项目",
          projectUrl:
            project?.status === "published"
              ? `/project/${existing.project_id}`
              : null,
          delivery: state.ok
            ? deliveryPayload(project, existing, base)
            : null,
          boundToAccount: true,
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

  // —— 解析目标项目列表：支持 single / bundle（套餐多项目）/ any（全站通兑任选）——
  const codeType = row.code_type || "single";
  const settings = getSettings();

  // 全站通兑码：未指定目标项目时，返回所有可兑换项目列表供用户选择
  if (codeType === "any") {
    const selectedId = String(body.selectedProjectId ?? "").trim();
    if (!selectedId) {
      const candidates = db
        .prepare(
          `SELECT id, title, price, summary, delivery_file, delivery_files, delivery_url, delivery_links, delivery_code, delivery_note
             FROM projects
            WHERE status = 'published' AND deleted_at IS NULL
              AND (publish_at IS NULL OR publish_at = '' OR publish_at <= datetime('now','localtime'))
            ORDER BY sort_order DESC, updated_at DESC`
        )
        .all() as Array<{
        id: string;
        title: string;
        price: string | null;
        summary: string;
        delivery_file: string | null;
        delivery_files: string | null;
        delivery_url: string | null;
        delivery_links: string | null;
        delivery_code: string | null;
        delivery_note: string | null;
      }>;
      const availableProjects = candidates
        .filter((c) => {
          const full = getProjectForDeliveryAnyStatus(c.id);
          return full ? hasDelivery(full) : false;
        })
        .map((c) => ({
          id: c.id,
          title: c.title,
          price: c.price,
          summary: c.summary,
        }));
      return NextResponse.json({
        ok: false,
        needsProjectSelect: true,
        message: "这是一张全站通兑码，请选择你要兑换的目标项目：",
        availableProjects,
      });
    }
    row.project_id = selectedId;
  }

  // 套餐合集码：一次性核销并签发多个项目凭证
  if (codeType === "bundle") {
    let bundleIds: string[] = [];
    try {
      const parsed = JSON.parse(row.bundle_project_ids || "[]");
      if (Array.isArray(parsed)) {
        bundleIds = parsed.map((x) => String(x).trim()).filter(Boolean);
      }
    } catch {
      bundleIds = [];
    }
    if (bundleIds.length === 0) bundleIds = [row.project_id];

    const bundleProjects: Project[] = [];
    const skippedBundleIds: string[] = [];
    for (const pid of bundleIds) {
      const p = getProjectForDeliveryAnyStatus(pid);
      if (!p || p.status !== "published" || !hasDelivery(p)) {
        skippedBundleIds.push(pid);
        continue;
      }
      bundleProjects.push(p);
    }
    if (bundleProjects.length === 0) {
      logRedeem(row.project_id, "fail");
      return NextResponse.json(
        { ok: false, message: "该套餐内暂无可兑换的已发布交付项目，请联系管理员" },
        { status: 409 }
      );
    }

    const commitBundle = db.transaction((): Array<{ project: Project; grant: GrantRow }> | null => {
      const res = db
        .prepare(
          `UPDATE redeem_codes
              SET status = 'used',
                  redeemed_at = datetime('now','localtime'),
                  redeemed_ip = ?
            WHERE code = ?
              AND status = 'unused'
              AND (expires_at IS NULL OR expires_at > datetime('now','localtime'))`
        )
        .run(ip, code);
      if (res.changes === 0) return null;

      logRedeem(row.project_id, "success");
      const out: Array<{ project: Project; grant: GrantRow }> = [];
      for (const proj of bundleProjects) {
        const parsedPrice = proj.price
          ? Number(String(proj.price).match(/(\d+(?:\.\d+)?)/)?.[1] ?? 0)
          : null;
        const g = createGrant({
          projectId: proj.id,
          userId: user?.id ?? null,
          email: email || user?.email || null,
          priceSnapshot:
            parsedPrice && Number.isFinite(parsedPrice) ? parsedPrice : null,
          code,
          expireDays: resolveExpireDays(
            proj.deliveryExpireDays,
            Number(settings.download_expire_days)
          ),
          maxDownloads: resolveMaxDownloads(
            proj.deliveryMaxDownloads,
            Number(settings.download_max_downloads)
          ),
          source: "redeem",
        });
        if (g) out.push({ project: proj, grant: g });
      }
      return out;
    });

    const bundleGrants = commitBundle();
    if (!bundleGrants) {
      logRedeem(row.project_id, "fail");
      return NextResponse.json(
        { ok: false, message: "兑换码已被使用，请确认是否重复提交。" },
        { status: 409 }
      );
    }

    const cookieStore = await cookies();
    for (const { project: proj, grant: g } of bundleGrants) {
      cookieStore.set(grantCookieName(proj.id), g.token, {
        httpOnly: true,
        secure: isSecureRequest(req),
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 3600,
      });
    }

    const bundleItems = bundleGrants.map(({ project: proj, grant: g }) => ({
      projectId: proj.id,
      projectTitle: proj.title,
      projectUrl: `/project/${proj.id}`,
      delivery: deliveryPayload(proj, g, base),
    }));

    // 套餐码核销邮件副本 + 管理员通知
    let bundleMailStatus: "sent" | "failed" | "skipped" | "none" = "none";
    if (email) {
      const sections: string[] = [
        `你已使用套餐兑换码「${code}」一次性解锁以下 ${bundleItems.length} 个项目：`,
        "",
      ];
      for (const { project: proj, grant: g } of bundleGrants) {
        sections.push(`【${proj.title}】`);
        for (let i = 0; i < (proj.deliveryFiles ?? []).length; i++) {
          const f = proj.deliveryFiles![i];
          sections.push(
            `  站内下载（${f.label}）：${base}/api/download/${g.token}?channel=file&index=${i}`
          );
        }
        for (let i = 0; i < (proj.deliveryLinks ?? []).length; i++) {
          const l = proj.deliveryLinks![i];
          sections.push(
            `  ${l.label}：${base}/api/download/${g.token}?channel=link&index=${i}${l.code ? `  提取码：${l.code}` : ""}`
          );
        }
        if (proj.deliveryNote) sections.push(`  说明：${proj.deliveryNote}`);
        sections.push("");
      }
      sections.push(
        user
          ? `跨设备查看：${base}/account`
          : `提示：注册账号后可跨设备查看：${base}/register`
      );
      bundleMailStatus = await sendMail({
        to: email,
        subject: `【${settings.site_name}】套餐兑换成功（共 ${bundleItems.length} 个项目）`,
        text: sections.join("\n"),
      });
    }
    if (settings.notify_email) {
      await sendMail({
        to: settings.notify_email,
        subject: `【${settings.site_name}】新套餐兑换：${bundleItems.map((x) => x.projectTitle).join("、")}`,
        text: [
          `套餐项目（${bundleItems.length} 项）：${bundleItems.map((x) => x.projectTitle).join("、")}`,
          `兑换码：${code}`,
          `用户：${user ? `${user.email}（ID ${user.id}）` : email || "未登录访客"}`,
          `IP：${ip || "未知"}`,
          `时间：${new Date().toLocaleString("zh-CN")}`,
        ].join("\n"),
      });
    }

    const skippedHint =
      skippedBundleIds.length > 0
        ? `（另有 ${skippedBundleIds.length} 个项目已下架或暂未配置交付，如有疑问请联系客服）`
        : "";

    noteAccess(req.headers.get("x-request-id"), { action: "redeem", projects: bundleItems.map(item => item.projectId) });
    return NextResponse.json({
      ok: true,
      isBundle: true,
      message:
        bundleMailStatus === "sent"
          ? `套餐兑换成功！已解锁 ${bundleItems.length} 个项目，交付信息已发送至你的邮箱${skippedHint}`
          : `套餐兑换成功！已一次性解锁 ${bundleItems.length} 个项目${skippedHint}`,
      projectId: bundleItems[0]?.projectId,
      projectTitle: bundleItems.map((x) => x.projectTitle).join("、"),
      projectUrl: bundleItems[0]?.projectUrl ?? null,
      delivery: bundleItems[0]?.delivery ?? null,
      bundleItems,
      skippedCount: skippedBundleIds.length,
      mailStatus: bundleMailStatus,
      boundToAccount: Boolean(user),
    });
  }

  // —— 项目状态校验：下架 / 不存在 / 未配置交付的项目禁止核销，绝不扣码 ——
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
  if (!hasDelivery(project)) {
    logRedeem(row.project_id, "fail");
    return NextResponse.json(
      {
        ok: false,
        message:
          "该项目暂未配置交付内容，暂不可核销（兑换码未被消耗），请联系管理员配置后再试。",
      },
      { status: 409 }
    );
  }

  // —— 防误扣：已登录用户若已持有该项目的有效凭证，未二次确认前不消耗新码 ——
  if (user && !body.confirmDuplicate) {
    const owned = findUserGrantForProject(user.id, row.project_id);
    if (owned && checkGrantState(owned, { ignoreDownloadLimit: true }).ok) {
      return NextResponse.json(
        {
          ok: false,
          duplicateWarning: true,
          projectId: row.project_id,
          projectTitle: project.title,
          message: `你已经拥有「${project.title}」的有效下载凭证，再次核销将会消耗这张新兑换码。`,
        },
        { status: 409 }
      );
    }
  }

  // —— 核销 + 建凭证 + 写日志：三步要么全成，要么全不成 ——
  const commit = db.transaction((): GrantRow | null => {
    const res = db
      .prepare(
        `UPDATE redeem_codes
            SET status = 'used',
                project_id = ?,
                redeemed_at = datetime('now','localtime'),
                redeemed_ip = ?
          WHERE code = ?
            AND status = 'unused'
            AND (expires_at IS NULL OR expires_at > datetime('now','localtime'))`
      )
      .run(row.project_id, ip, code);

    // 已被并发请求抢先核销
    if (res.changes === 0) return null;

    logRedeem(row.project_id, "success");

    const parsedPrice = project.price
      ? Number(String(project.price).match(/(\d+(?:\.\d+)?)/)?.[1] ?? 0)
      : null;

    return createGrant({
      projectId: row.project_id,
      userId: user?.id ?? null,
      email: email || user?.email || null,
      priceSnapshot: parsedPrice && Number.isFinite(parsedPrice) ? parsedPrice : null,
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
      deliveryLines.push(`下载次数上限：每个文件/渠道 ${grant.max_downloads} 次`);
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

  noteAccess(req.headers.get("x-request-id"), { action: "redeem", projects: [row.project_id] });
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
