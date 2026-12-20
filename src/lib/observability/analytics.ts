import { normalizeRoute } from "./http-metrics";
import { safePath } from "./audience";
import { getObsDb } from "@/lib/obs-db";
import { getDb } from "@/lib/db";
import { COUNTRY_LABELS, getBotExcludedTotal } from "./traffic";
import { parseTimeWindow } from "./api-envelope";

const hour = 3600000,
  day = 24 * hour;
const iso = (time: number) => new Date(time).toISOString();
type Point = { time: number; pv: number; uv: number | null; sessions: number };
type Count = { label: string; value: number };
export type Visit = {
  at: string;
  visitor: string;
  session: string;
  kind: string;
  path: string;
  region: string;
  browser: string;
  os: string;
  device: string;
  source: string;
  logged: number;
  request_id: string;
  project: string | null;
};
export function sessionTrail(session: string) {
  return getObsDb()
    .prepare(
      "SELECT * FROM (SELECT * FROM obs_visits WHERE session=? ORDER BY id DESC LIMIT 200) ORDER BY id",
    )
    .all(session) as Visit[];
}

export function analytics(params: URLSearchParams) {
  const db = getObsDb();
  const { sinceIso, untilIso } = parseTimeWindow(params);
  const from = Date.parse(sinceIso),
    to = Date.parse(untilIso);
  const step = to - from <= hour + 1000 ? 60000 : to - from <= hour * 48 + 1000 ? hour : day;
  const offset = Math.max(-840, Math.min(840, Math.trunc(Number(params.get("offset")) || 0))) * 60000;
  const floor = (t: number) => Math.floor((t - offset) / step) * step + offset;
  const args = [sinceIso, untilIso];
  const first = (
    db.prepare("SELECT MIN(at) first FROM obs_visits WHERE kind='view'").get() as {
      first: string | null;
    }
  ).first;
  // 只补齐首条保留明细之前的历史。跨界桶需按路径、地区扣除已计入的明细。
  const boundary = first ? Date.parse(first) : Date.now();
  const time = " at>=? AND at<? ";
  const views = " FROM obs_visits WHERE kind='view' AND " + time;
  const points = new Map<number, Point>();
  for (let t = floor(from); t < to; t += step) points.set(t, { time: t, pv: 0, uv: 0, sessions: 0 });
  const groups = db
    .prepare(
      "SELECT CAST((unixepoch(at)-?)/? AS INTEGER)*?+? AS t,count(*) pv,count(distinct visitor) uv,sum(entry) sessions" +
        views +
        " GROUP BY t",
    )
    .all(offset / 1000, step / 1000, step / 1000, offset / 1000, ...args) as (Point & { t: number })[];
  for (const row of groups)
    points.set(row.t * 1000, { time: row.t * 1000, pv: row.pv, uv: row.uv, sessions: row.sessions });
  // 旧版只有小时汇总，已清理的时间段优先使用小时、再回退至每日汇总。
  function history(start: number, end: number) {
    if (start >= boundary) return [];
    const limit = Math.min(end, boundary);
    const firstHour = (
      db.prepare("SELECT MIN(bucket_at) t FROM obs_traffic_buckets WHERE granularity='hour'").get() as {
        t: string | null;
      }
    ).t;
    const cutoff = firstHour ? Date.parse(firstHour) : Infinity;
    const firstMinute = (
      db.prepare("SELECT MIN(bucket_at) t FROM obs_traffic_buckets WHERE granularity='minute'").get() as {
        t: string | null;
      }
    ).t;
    const minutesFrom = firstMinute ? Math.ceil(Date.parse(firstMinute) / hour) * hour : Infinity;
    const result: { bucket_at: string; path: string; region: string; pv: number; sessions: number }[] = [];
    const overlaps = new Map<string, { pv: number; sessions: number }>();
    for (const [unit, lo, hi] of [
      ["day", start, Math.min(limit, Math.floor(cutoff / day) * day)],
      ["hour", Math.max(start, cutoff), Math.min(limit, minutesFrom)],
      ["minute", Math.max(start, minutesFrom), limit],
    ] as const) {
      if (lo >= hi) continue;
      const rows = db
        .prepare(
          "SELECT bucket_at,path_template path,country_code region,pv,session_starts sessions FROM obs_traffic_buckets WHERE granularity=? AND bucket_at>=? AND bucket_at<? ORDER BY bucket_at",
        )
        .all(unit, iso(lo), iso(hi)) as typeof result;
      for (const row of rows) {
        const finish = Date.parse(row.bucket_at) + (unit === "day" ? day : unit === "hour" ? hour : 60000);
        if (finish > boundary) {
          if (!overlaps.size) {
            const retained = db
              .prepare("SELECT path,region,count(*) pv,sum(entry) sessions" + views + " GROUP BY path,region")
              .all(iso(boundary), iso(finish)) as {
              path: string;
              region: string;
              pv: number;
              sessions: number;
            }[];
            for (const r of retained) {
              const key = JSON.stringify([normalizeRoute(r.path).slice(0, 200), r.region]);
              const item = overlaps.get(key) ?? { pv: 0, sessions: 0 };
              item.pv += r.pv;
              item.sessions += r.sessions;
              overlaps.set(key, item);
            }
          }
          const overlap = overlaps.get(JSON.stringify([row.path, row.region]));
          if (overlap) {
            row.pv -= overlap.pv;
            row.sessions -= overlap.sessions;
          }
        }
        if (row.pv > 0) result.push(row);
      }
    }
    return result;
  }
  const old = history(from, to);
  for (const row of old) {
    const p = points.get(floor(Date.parse(row.bucket_at)));
    if (p) {
      p.pv += row.pv;
      p.sessions += row.sessions;
      p.uv = null;
    }
  }
  const trend = [...points.values()];
  const totals = db
    .prepare(
      "SELECT count(distinct visitor) uv,count(distinct CASE WHEN logged=1 THEN visitor END) logged" + views,
    )
    .get(...args) as { uv: number; logged: number };
  const newVisitors = (
    db
      .prepare(
        "SELECT count(distinct visitor) n" +
          views +
          " AND visitor IN (SELECT visitor_hash FROM obs_visitor_seen WHERE first_seen_at>=? AND first_seen_at<?)",
      )
      .get(...args, ...args) as { n: number }
  ).n;
  const previousStart = from - (to - from);
  const previous = db
    .prepare("SELECT count(*) pv,count(distinct visitor) uv,coalesce(sum(entry),0) sessions" + views)
    .get(iso(previousStart), sinceIso) as Point;
  const previousOld = history(previousStart, from);
  for (const p of previousOld) {
    previous.pv += p.pv;
    previous.sessions += p.sessions;
    previous.uv = null;
  }
  const active = (minutes: number) =>
    (
      db
        .prepare("SELECT count(*) n FROM obs_visitor_seen WHERE last_seen_at>=?")
        .get(iso(Date.now() - minutes * 60000)) as { n: number }
    ).n;
  function distribution(col: "region" | "source" | "device" | "browser" | "os") {
    const rows = db
      .prepare(
        "SELECT " +
          col +
          " label,count(*) value" +
          views +
          (col === "source" ? " AND entry=1" : "") +
          " GROUP BY label ORDER BY value DESC LIMIT 10",
      )
      .all(...args) as Count[];
    const rest =
      (col === "source" ? groups.reduce((n, p) => n + p.sessions, 0) : groups.reduce((n, p) => n + p.pv, 0)) -
      rows.reduce((n, r) => n + r.value, 0);
    if (rest > 0) rows.push({ label: "其余", value: rest });
    return rows;
  }
  const top = db
    .prepare(
      "SELECT path,count(*) pv,count(distinct visitor) uv,sum(entry) sessions" +
        views +
        " GROUP BY path ORDER BY pv DESC LIMIT 15",
    )
    .all(...args) as { path: string; pv: number; uv: number | null; sessions: number }[];
  const pages = new Map(top.map((p) => [p.path, p]));
  for (const row of old) {
    const path = safePath(row.path);
    const item = pages.get(path) ?? { path, pv: 0, uv: null, sessions: 0 };
    item.pv += row.pv;
    item.sessions += row.sessions;
    item.uv = null;
    pages.set(path, item);
  }
  const recent = db
    .prepare(
      "SELECT * FROM obs_visits WHERE id IN (SELECT max(id)" +
        views +
        " GROUP BY session) ORDER BY id DESC LIMIT 20",
    )
    .all(...args) as Visit[];
  const stats = db
    .prepare(
      "SELECT kind label,count(distinct visitor) value FROM obs_visits WHERE " + time + " GROUP BY kind",
    )
    .all(...args) as Count[];
  // 可选的注册和套餐浏览不作为兑换前置条件，阶段按同一访客、同一项目和事件先后关联。
  const projects = db
    .prepare(
      "WITH cohort AS (SELECT project,visitor,min(id) seen,count(*) pv" +
        views +
        " AND project IS NOT NULL GROUP BY project,visitor), redeemed AS (SELECT c.*,min(v.id) used FROM cohort c LEFT JOIN obs_visits v ON v.visitor=c.visitor AND v.project=c.project AND v.kind='redeem' AND v.id>c.seen AND v.at<? GROUP BY c.project,c.visitor) SELECT project,visitor,pv,used,EXISTS(SELECT 1 FROM obs_visits d WHERE d.visitor=r.visitor AND d.project=r.project AND d.kind='download' AND d.id>r.used AND d.at<?) downloaded FROM redeemed r",
    )
    .iterate(...args, untilIso, untilIso) as Iterable<{
    project: string;
    visitor: string;
    pv: number;
    used: number | null;
    downloaded: number;
  }>;
  const rank = new Map<
    string,
    { id: string; title: string; pv: number; uv: number; redeemed: number; downloads: number }
  >();
  const viewers = new Set<string>(),
    redeemers = new Set<string>(),
    downloaders = new Set<string>();
  for (const r of projects) {
    const item = rank.get(r.project) ?? {
      id: r.project,
      title: r.project,
      pv: 0,
      uv: 0,
      redeemed: 0,
      downloads: 0,
    };
    item.pv += r.pv;
    item.uv++;
    viewers.add(r.visitor);
    if (r.used) {
      item.redeemed++;
      redeemers.add(r.visitor);
    }
    if (r.downloaded) {
      item.downloads++;
      downloaders.add(r.visitor);
    }
    rank.set(r.project, item);
  }
  const ranking = [...rank.values()].sort((a, b) => b.redeemed - a.redeemed || b.uv - a.uv).slice(0, 20);
  const title = getDb().prepare("SELECT title FROM projects WHERE id=?");
  for (const item of ranking)
    item.title = (title.get(item.id) as { title: string } | undefined)?.title || item.id;
  const regions = distribution("region").map((r) => ({ ...r, label: COUNTRY_LABELS[r.label] || r.label }));
  for (const row of old) {
    const label = COUNTRY_LABELS[row.region] || row.region;
    const found = regions.find((r) => r.label === label);
    if (found) found.value += row.pv;
    else regions.push({ label, value: row.pv });
  }
  regions.sort((a, b) => b.value - a.value);
  const latest = (
    db.prepare("SELECT max(last_seen_at) t FROM obs_visitor_seen").get() as { t: string | null }
  ).t;
  return {
    sinceIso,
    untilIso,
    latest,
    step,
    trend,
    pv: trend.reduce((n, p) => n + p.pv, 0),
    sessions: trend.reduce((n, p) => n + p.sessions, 0),
    uv: totals.uv,
    visitorsWithHistory:
      old.length && !params.has("to")
        ? (
            db.prepare("SELECT COUNT(*) n FROM obs_visitor_seen WHERE last_seen_at>=?").get(sinceIso) as {
              n: number;
            }
          ).n
        : null,
    logged: totals.logged,
    newVisitors,
    previous,
    active5: active(5),
    active30: active(30),
    excluded: getBotExcludedTotal(),
    historical: old.length > 0,
    top: [...pages.values()].sort((a, b) => b.pv - a.pv).slice(0, 15),
    recent,
    regions,
    sources: distribution("source"),
    devices: distribution("device"),
    browsers: distribution("browser"),
    systems: distribution("os"),
    stats,
    ranking,
    funnel: [totals.uv, viewers.size, redeemers.size, downloaders.size],
  };
}
export type Analytics = ReturnType<typeof analytics>;
