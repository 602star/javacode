import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getObsDb } from "@/lib/obs-db";
import { getClientIp, isTrustedPeer } from "@/lib/rate-limit";
import { contexts } from "./request-context";
import { client, maskIp, regionFor, safePath, sourceHost } from "./audience";
import { generateRequestId } from "./config";
import { httpMetrics, normalizeRoute } from "./http-metrics";
import { extractCountryCode, isBotUserAgent, recordAction } from "./traffic";

type Row = (string | number | null)[];
const state = globalThis as typeof globalThis & { __accessStarted?: boolean; __accessQueue?: Row[] };
const queue = (state.__accessQueue ??= []);
export function flushAccess() {
  if (!queue.length) return;
  try {
    const db = getObsDb();
    const insert = db.prepare(
      "INSERT INTO obs_http_error_events (occurred_at,request_id,method,route_template,path,status,duration_ms,ip,error_code,message,region,source,device,browser,os,bot) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    db.transaction(() => {
      for (const row of queue) insert.run(...row);
    })();
    queue.length = 0;
  } catch {
    if (queue.length > 2000) queue.splice(0, queue.length - 2000);
  }
}

function start(req: IncomingMessage, res: ServerResponse) {
  const path = safePath(req.url || "/");
  if (!path.startsWith("/")) return;
  if (
    /^\/(_next\/|covers\/|api\/(health|livez|readyz|version)(\/|$))|\.(css|js|png|gif|jpe?g|webp|avif|svg|ico|woff2?|map)$/i.test(
      path,
    ) ||
    req.headers["next-router-prefetch"]
  )
    return;
  const time = performance.now();
  const id = generateRequestId();
  req.headers["x-request-id"] = id;
  res.setHeader("x-request-id", id);
  const peer = req.socket.remoteAddress || "";
  const trusted = isTrustedPeer(peer);
  const headers = new Headers();
  if (trusted)
    for (const name of [
      "x-forwarded-for",
      "x-real-ip",
      "cf-ipcountry",
      "x-vercel-ip-country",
      "x-country-code",
    ]) {
      const value = req.headers[name];
      if (typeof value === "string") headers.set(name, value);
    }
  const ip =
    trusted && (headers.has("x-forwarded-for") || headers.has("x-real-ip")) ? getClientIp({ headers }) : peer;
  const region = regionFor(ip, extractCountryCode(headers));
  contexts.set(id, { ip, region });
  const ua = (req.headers["user-agent"] || "").slice(0, 300);
  const bot = isBotUserAgent(ua);
  const method = req.method || "GET";
  const source = sourceHost(req.headers.referer, req.headers.host || "");
  const visitorKey = req.headers.cookie?.match(/(?:^|;\s*)cn_obs_vid=([a-z0-9_-]{8,64})(?:;|$)/i)?.[1];
  const done = () => {
    const ctx = contexts.get(id);
    contexts.delete(id);
    if (!ctx) return;
    try {
      const durationMs = Math.round((performance.now() - time) * 10) / 10;
      const status = res.writableFinished ? res.statusCode : 499;
      const { device, browser, os } = client(ua);
      httpMetrics.record({ method, path: status === 404 ? "/:not-found" : path, status, durationMs });
      queue.push([
        new Date().toISOString(),
        id,
        method,
        normalizeRoute(path),
        path,
        status,
        durationMs,
        maskIp(ip),
        ctx.errorCode ?? null,
        ctx.message ?? null,
        region,
        source,
        device,
        browser,
        os,
        bot ? "1" : "0",
      ]);
      if (queue.length >= 200) flushAccess();
      if (ctx.action && status >= 200 && status < 400 && !bot && visitorKey && req.headers.dnt !== "1") {
        for (const project of ctx.projects || [null])
          recordAction({ visitorKey, kind: ctx.action, project, requestId: id });
      }
    } catch {
      /* 请求完成后尽力采集 */
    }
  };
  res.once("finish", done);
  res.once("close", done);
}

export function observeHttp() {
  if (process.env.NEXT_PHASE === "phase-production-build" || state.__accessStarted) return;
  state.__accessStarted = true;
  subscribe("http.server.request.start", (message) => {
    try {
      const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
      start(request, response);
    } catch {
      /* 诊断通道不能向 HTTP 服务抛错 */
    }
  });
  setInterval(flushAccess, 1000).unref();
  process.once("exit", flushAccess);
}
