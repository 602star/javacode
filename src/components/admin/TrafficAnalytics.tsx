"use client";
import { useEffect, useState, useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { Analytics, Visit } from "@/lib/observability/analytics";
const Chart = dynamic(() => import("./TrafficCharts"), {
  ssr: false,
  loading: () => <div className="h-60 animate-pulse rounded-lg bg-primary-soft" />,
});
const ranges = {
  "1h": "近 1 小时",
  today: "今天",
  yesterday: "昨天",
  "24h": "近 24 小时",
  "7d": "近 7 天",
  "30d": "近 30 天",
  custom: "自定义",
};
const kinds: Record<string, string> = {
  view: "浏览",
  bundle: "查看套餐",
  register: "注册成功",
  redeem: "兑换成功",
  download: "完整文件响应",
  partial: "分段响应",
  redirect: "外链跳转",
};
const panel = "min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5";
const btn =
  "rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:border-primary hover:text-primary";
const empty = <p className="py-10 text-center text-sm text-muted">所选时段暂无明细</p>;
const fmt = (s: string) => new Date(s).toLocaleString("zh-CN", { hour12: false });
const percent = (n: number, total: number) => (total ? Number(((n / total) * 100).toFixed(1)) + "%" : "—");
const local = (s: string) => {
  const d = new Date(s);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23);
};
function Bars({ rows }: { rows: Analytics["devices"] }) {
  const total = rows.reduce((n, r) => n + r.value, 0);
  return rows.length ? (
    <div className="mt-4 max-h-60 space-y-4 overflow-auto">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span className="truncate">{r.label}</span>
            <span className="whitespace-nowrap tabular-nums">
              {r.value} · {percent(r.value, total)}
            </span>
          </div>
          <div className="h-1.5 rounded bg-line">
            <div className="h-full rounded bg-primary" style={{ width: percent(r.value, total) }} />
          </div>
        </div>
      ))}
    </div>
  ) : (
    empty
  );
}
function Panel({
  title,
  note,
  children,
  className = "",
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={panel + " " + className}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        <span className="text-xs text-muted">{note}</span>
      </div>
      {children}
    </section>
  );
}
function delta(now: number, prev: number | null) {
  if (prev === null) return "上期数据不完整";
  if (!prev) return now ? "上期为 0" : "与上期持平";
  return "较上期 " + (now > prev ? "+" : "") + percent(now - prev, prev);
}
function query(range: string, from: string, to: string) {
  const sp = new URLSearchParams({ range, offset: String(new Date().getTimezoneOffset()) });
  if (range === "today" || range === "yesterday") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = range === "today" ? new Date() : new Date(start);
    if (range === "yesterday") start.setDate(start.getDate() - 1);
    sp.set("from", start.toISOString());
    sp.set("to", end.toISOString());
  }
  if (range === "custom") {
    const a = new Date(from),
      b = new Date(to);
    if (!(b > a) || +b - +a > 366 * 86400000) throw Error("请设置有效的起止时间，最长 366 天");
    sp.set("from", a.toISOString());
    sp.set("to", b.toISOString());
  }
  return sp;
}
export default function TrafficAnalytics({ initial }: { initial: { from?: string; to?: string } }) {
  const [range, setRange] = useState(initial.from && initial.to ? "custom" : "24h");
  const [from, setFrom] = useState(initial.from || "");
  const [to, setTo] = useState(initial.to || "");
  const [auto, setAuto] = useState(true);
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<Analytics>();
  const [error, setError] = useState("");
  const [trail, setTrail] = useState<Visit[]>([]);
  const [audience, setAudience] = useState<"devices" | "browsers" | "systems">("devices");
  const dialog = useRef<HTMLDialogElement>(null);
  const selection = useRef("");
  useEffect(() => {
    let controller: AbortController | undefined;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const res = await fetch("/api/admin/ops/traffic?" + query(range, from, to), { signal });
        if (!res.ok) throw Error("访问分析加载失败，请检查登录状态后重试");
        const json = await res.json();
        if (!signal.aborted) {
          setData(json.data);
          setError("");
        }
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message);
      }
    }
    void load();
    const timer = auto
      ? setInterval(() => {
          if (!document.hidden) void load();
        }, 30000)
      : undefined;
    return () => {
      controller?.abort();
      clearInterval(timer);
    };
  }, [range, from, to, auto, tick]);
  async function open(v: Visit) {
    selection.current = v.session;
    try {
      const res = await fetch("/api/admin/ops/traffic?session=" + encodeURIComponent(v.session));
      if (!res.ok) throw Error();
      const json = await res.json();
      if (selection.current === v.session) {
        setTrail(json.data);
        dialog.current?.showModal();
      }
    } catch {
      setError("会话轨迹加载失败，请重试");
    }
  }
  const logs = (q = "") =>
    "/admin/logs?" +
    new URLSearchParams({
      type: "access",
      q,
      ...(data ? { from: local(data.sinceIso), to: local(data.untilIso) } : {}),
    });
  const metric = (key: string) => data?.stats.find((s) => s.label === key)?.value ?? 0;
  return (
    <div className="space-y-4 text-ink">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">访问分析</h1>
          <p className="mt-1 text-xs text-muted">
            前台页面 · 最近访问 {data?.latest ? fmt(data.latest) : "暂无"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="mr-2 text-xs">
            <input
              type="checkbox"
              checked={auto}
              className="accent-primary"
              onChange={(e) => setAuto(e.target.checked)}
            />{" "}
            每 30 秒刷新
          </label>
          <button className={btn} onClick={() => setTick((n) => n + 1)}>
            刷新
          </button>
          <Link className={btn} href={logs()}>
            访问日志 →
          </Link>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-1.5">
        {Object.entries(ranges).map(([key, label]) => (
          <button
            key={key}
            className={key === range ? "rounded-lg bg-primary px-3 py-2 text-sm text-white" : btn}
            onClick={() => setRange(key)}
          >
            {label}
          </button>
        ))}
        {range === "custom" && (
          <>
            <input
              aria-label="起始时间"
              className={btn}
              type="datetime-local"
              step="0.001"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            至
            <input
              aria-label="结束时间"
              className={btn}
              type="datetime-local"
              step="0.001"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </>
        )}
      </div>
      {error ? (
        <p role="alert" className={panel}>
          {error}
        </p>
      ) : !data ? (
        <p>正在读取访问数据…</p>
      ) : (
        <>
          {data.historical && (
            <p className="rounded-lg bg-primary-soft p-3 text-sm">
              包含历史汇总，旧记录按原始精度展示。趋势 UV、访客构成、来源与转化仅统计已保留的访问明细。
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ["浏览量 PV", data.pv, delta(data.pv, data.previous.pv)],
              [
                "独立访客 UV",
                data.visitorsWithHistory ?? data.uv,
                data.historical
                  ? data.visitorsWithHistory === null
                    ? "仅含保留明细"
                    : "含历史访客记录"
                  : delta(data.uv, data.previous.uv),
              ],
              ["近 5 分钟活跃", data.active5, "近 30 分钟 " + data.active30 + " 人"],
              ["会话次数", data.sessions, delta(data.sessions, data.previous.sessions)],
            ].map(([label, value, hint], i) => (
              <div key={label} className={panel}>
                <div className="text-sm text-muted">{label}</div>
                <div
                  className={"my-2 text-3xl font-semibold tabular-nums " + (i === 2 ? "text-primary" : "")}
                >
                  {value}
                </div>
                <div className="text-xs text-muted">{hint}</div>
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel
              title="访问趋势"
              note={
                (data.step === 60000 ? "每分钟" : data.step === 3600000 ? "每小时" : "每天") + " · 本地时间"
              }
              className="lg:col-span-2"
            >
              {data.pv ? <Chart data={data} /> : empty}
            </Panel>
            <Panel title="访问来源" note="按会话入口">
              {data.sources.length ? <Chart data={data} pie /> : empty}
            </Panel>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="访客地区" note="按浏览量">
              <Bars rows={data.regions} />
            </Panel>
            <Panel title="访问终端" note="按浏览量">
              <div className="flex gap-3 text-sm">
                {(["devices", "browsers", "systems"] as const).map((k, i) => (
                  <button
                    key={k}
                    className={audience === k ? "font-semibold text-primary" : "text-muted"}
                    onClick={() => setAudience(k)}
                  >
                    {["设备", "浏览器", "系统"][i]}
                  </button>
                ))}
              </div>
              <Bars rows={data[audience]} />
            </Panel>
            <Panel title="访客构成" note="按浏览器去重">
              <Bars
                rows={[
                  { label: "新访客", value: data.newVisitors },
                  { label: "回访访客", value: Math.max(0, data.uv - data.newVisitors) },
                ]}
              />
              <p className="mt-5 text-sm">
                登录访客 {data.logged} · 人均浏览{" "}
                {data.uv && !data.historical ? (data.pv / data.uv).toFixed(1) : "—"}
              </p>
              <p className="mt-3 text-xs text-muted">
                30 分钟无浏览后切分会话。当前实例已过滤 {data.excluded} 次疑似爬虫访问。
              </p>
            </Panel>
          </div>
          <Panel title="最近访客" note="每个会话显示最后浏览的页面，点击查看轨迹">
            {data.recent.length ? (
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      {["时间", "访客", "地区", "页面", "设备", "来源", ""].map((k) => (
                        <th className="pb-2 pr-4" key={k}>
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((v) => (
                      <tr
                        key={v.session}
                        className="cursor-pointer border-t border-line hover:bg-primary-soft"
                        onClick={() => open(v)}
                      >
                        <td className="py-3 pr-4">{fmt(v.at)}</td>
                        <td className="pr-4">
                          {v.logged ? "会员" : "游客"} {v.visitor.slice(0, 6)}
                        </td>
                        <td className="pr-4">{v.region}</td>
                        <td className="max-w-56 truncate pr-4">{v.path}</td>
                        <td className="pr-4">
                          {v.os} · {v.browser}
                        </td>
                        <td className="pr-4">{v.source}</td>
                        <td>
                          <button className="text-primary">轨迹 →</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              empty
            )}
          </Panel>
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="项目转化漏斗" note="同一访客按顺序完成，项目需一致">
              {data.funnel.map((n, i) => (
                <div className="mb-4" key={i}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{["访问网站", "浏览项目", "兑换该项目", "完整文件响应"][i]}</span>
                    <span>
                      {n} 人 · {percent(n, data.uv)}
                    </span>
                  </div>
                  <div className="h-3 rounded bg-line">
                    <div
                      className="h-full rounded bg-primary"
                      style={{ width: data.uv ? percent(n, data.uv) : 0 }}
                    />
                  </div>
                </div>
              ))}
              <p className="text-sm">
                查看套餐 {metric("bundle")} 人 · 注册 {metric("register")} 人 · 注册率{" "}
                {percent(metric("register"), data.uv)}
              </p>
              <p className="mt-2 text-xs leading-5 text-muted">
                兑换率 {percent(data.funnel[2], data.funnel[1])} · 完整响应率{" "}
                {percent(data.funnel[3], data.funnel[2])}。分段响应 {metric("partial")} 人和外链跳转{" "}
                {metric("redirect")} 人单列，无法确认客户端保存结果。
              </p>
            </Panel>
            <Panel title="热门页面" note="点击路径查看 HTTP 请求">
              {data.top.length ? (
                <div className="max-h-80 overflow-auto">
                  <table className="w-full text-right text-sm">
                    <thead>
                      <tr>
                        <th className="text-left">页面</th>
                        <th>PV</th>
                        <th>UV</th>
                        <th>入口</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top.map((p) => (
                        <tr key={p.path} className="border-t border-line">
                          <td className="max-w-48 truncate py-2 text-left">
                            <Link className="text-primary" href={logs(p.path)}>
                              {p.path}
                            </Link>
                          </td>
                          <td>{p.pv}</td>
                          <td>{p.uv ?? "—"}</td>
                          <td>{p.sessions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                empty
              )}
            </Panel>
          </div>
          <Panel title="项目转化排行" note="按兑换人数排序 · 前 20 项">
            {data.ranking.length ? (
              <div className="overflow-auto">
                <table className="w-full whitespace-nowrap text-right text-sm">
                  <thead>
                    <tr>
                      <th className="text-left">项目</th>
                      {["PV", "访客", "兑换人数", "兑换率", "完整响应人数", "完整响应率"].map((t) => (
                        <th className="pl-4" key={t}>
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.ranking.map((p) => (
                      <tr key={p.id} className="border-t border-line">
                        <td className="max-w-60 truncate py-3 text-left">{p.title}</td>
                        <td>{p.pv}</td>
                        <td>{p.uv}</td>
                        <td>{p.redeemed}</td>
                        <td>{percent(p.redeemed, p.uv)}</td>
                        <td>{p.downloads}</td>
                        <td>{percent(p.downloads, p.redeemed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              empty
            )}
          </Panel>
        </>
      )}
      <dialog
        ref={dialog}
        className="m-auto max-h-[80vh] w-[min(92vw,34rem)] rounded-2xl bg-surface p-6 text-ink backdrop:bg-black/40"
      >
        <div className="mb-5 flex justify-between">
          <h2 className="font-semibold">会话轨迹 · 最近 200 条</h2>
          <button className="text-primary" onClick={() => dialog.current?.close()}>
            关闭
          </button>
        </div>
        {trail.length
          ? trail.map((v, i) => (
              <div key={i} className="border-l-2 border-primary pb-4 pl-4 text-sm">
                <p className="text-xs text-muted">
                  {fmt(v.at)}{" "}
                  {i > 0
                    ? " · 间隔 " + Math.round((Date.parse(v.at) - Date.parse(trail[i - 1].at)) / 1000) + " 秒"
                    : ""}
                </p>
                <p className="mt-1 break-all">
                  {kinds[v.kind]} · {v.path} {v.project && v.kind !== "view" ? " · 项目 " + v.project : ""}
                </p>
                {v.request_id && (
                  <Link
                    className="text-xs text-primary"
                    href={"/admin/logs?type=access&requestId=" + encodeURIComponent(v.request_id)}
                  >
                    {v.kind === "view" ? "查看埋点请求" : "关联请求"} →
                  </Link>
                )}
              </div>
            ))
          : empty}
      </dialog>
    </div>
  );
}
