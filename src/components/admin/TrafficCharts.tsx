"use client";
import { useEffect, useRef } from "react";
import { init, use as registerCharts } from "echarts/core";
import { LineChart, PieChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { Analytics } from "@/lib/observability/analytics";

registerCharts([LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);
export default function TrafficCharts({ data, pie = false }: { data: Analytics; pie?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const chart = init(el);
    const draw = () => {
      const style = getComputedStyle(el);
      const color = style.getPropertyValue("--color-muted").trim();
      const line = style.getPropertyValue("--color-line").trim();
      const palette = [
        style.getPropertyValue("--color-primary").trim(),
        "#15958b",
        "#6384ce",
        "#b98643",
        "#a579bd",
        "#82948b",
      ];
      const labels = data.trend.map((p) =>
        new Date(p.time).toLocaleString("zh-CN", {
          month: "2-digit",
          day: "2-digit",
          ...(data.step < 86400000 ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
        }),
      );
      chart.setOption({
        color: palette,
        animationDuration: 300,
        tooltip: { trigger: pie ? "item" : "axis", renderMode: "richText", confine: true },
        legend: {
          textStyle: { color },
          type: "scroll",
          pageTextStyle: { color },
          ...(pie ? { bottom: 0 } : { top: 0, right: 0 }),
        },
        ...(pie
          ? {
              graphic: [
                {
                  type: "text",
                  left: "center",
                  top: "39%",
                  style: {
                    text: data.sources.reduce((sum, s) => sum + s.value, 0) + " 次会话",
                    fill: color,
                    font: "600 15px sans-serif",
                  },
                },
              ],
              series: [
                {
                  type: "pie",
                  radius: ["42%", "67%"],
                  center: ["50%", "43%"],
                  label: { show: false },
                  data: data.sources.map((s) => ({ name: s.label, value: s.value })),
                },
              ],
            }
          : {
              grid: { left: 8, right: 16, top: 42, bottom: 8, containLabel: true },
              xAxis: {
                type: "category",
                boundaryGap: false,
                data: labels,
                axisLabel: {
                  color,
                  hideOverlap: true,
                  formatter: (v: string) => (data.step >= 86400000 ? v : v.slice(-5)),
                },
                axisLine: { lineStyle: { color: line } },
              },
              yAxis: {
                type: "value",
                minInterval: 1,
                axisLabel: { color },
                splitLine: { lineStyle: { color: line, type: "dashed" } },
              },
              series: (["pv", "uv"] as const).map((key, i) => ({
                name: i ? "独立访客 UV" : "浏览量 PV",
                type: "line",
                symbol: "circle",
                symbolSize: 6,
                showSymbol: data.trend.length < 40,
                lineStyle: { width: 2.5, type: i ? "dashed" : "solid" },
                areaStyle: { opacity: i ? 0.05 : 0.12 },
                data: data.trend.map((p) => p[key]),
              })),
            }),
      });
    };
    draw();
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(el);
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      resize.disconnect();
      theme.disconnect();
      chart.dispose();
    };
  }, [data, pie]);
  return (
    <div
      ref={ref}
      className="h-60 w-full"
      role="img"
      aria-label={pie ? "来源占比" : "浏览量和独立访客趋势"}
    />
  );
}
