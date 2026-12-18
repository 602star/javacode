import { NextRequest, NextResponse } from "next/server";
import { requireSuper } from "@/lib/auth";
import { updateSettings } from "@/lib/settings";
import { logAdmin } from "@/lib/admin-log";
import { getClientIp } from "@/lib/rate-limit";
import {
  getProviderConfigStatus,
  saveDbReleaseToken,
} from "@/lib/updater/provider";

export const dynamic = "force-dynamic";

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export async function PUT(req: NextRequest) {
  const guard = await requireSuper();
  if ("error" in guard) return guard.error;

  let body: {
    repo?: unknown;
    channel?: unknown;
    token?: unknown;
    clearToken?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const patch: Record<string, string> = {};
  const changes: string[] = [];

  if (typeof body.repo === "string") {
    const repo = body.repo.trim();
    if (repo && !REPO_PATTERN.test(repo)) {
      return NextResponse.json(
        { error: "仓库格式无效，应为 owner/repo（如 602star/javacode）" },
        { status: 400 }
      );
    }
    patch.update_repo = repo;
    changes.push(`仓库=${repo || "空"}`);
  }

  if (typeof body.channel === "string") {
    const channel = body.channel.trim();
    if (channel !== "stable" && channel !== "beta") {
      return NextResponse.json({ error: "更新渠道仅支持 stable 或 beta" }, { status: 400 });
    }
    patch.update_channel = channel;
    changes.push(`渠道=${channel}`);
  }

  if (body.clearToken === true) {
    saveDbReleaseToken(null);
    changes.push("清除数据库 Release Token");
  } else if (typeof body.token === "string" && body.token.trim() !== "") {
    const token = body.token.trim();
    if (/\s/.test(token) || token.length < 10 || token.length > 512) {
      return NextResponse.json(
        { error: "Release Token 格式无效（不能包含空白字符，长度需在 10~512 之间）" },
        { status: 400 }
      );
    }
    saveDbReleaseToken(token);
    changes.push("更新数据库加密 Release Token");
  }

  if (Object.keys(patch).length > 0) {
    updateSettings(patch);
  }

  if (changes.length === 0) {
    return NextResponse.json({ error: "没有需要保存的配置变更" }, { status: 400 });
  }

  logAdmin(
    guard.session,
    "updates.config",
    null,
    changes.join("；"),
    getClientIp(req)
  );

  return NextResponse.json(
    { ok: true, provider: getProviderConfigStatus() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
