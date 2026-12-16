"use client";

function fmtLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function DateRangeFilter({
  from,
  to,
  onChange,
  label = "时间：",
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  label?: string;
}) {
  function applyPreset(preset: "today" | "7d" | "30d" | "month") {
    const now = new Date();
    const end = fmtLocalDate(now);
    if (preset === "today") {
      onChange(end, end);
      return;
    }
    if (preset === "month") {
      const start = fmtLocalDate(new Date(now.getFullYear(), now.getMonth(), 1));
      onChange(start, end);
      return;
    }
    const days = preset === "7d" ? 6 : 29;
    const startDate = new Date(now);
    startDate.setDate(now.getDate() - days);
    onChange(fmtLocalDate(startDate), end);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {label && <span className="text-muted">{label}</span>}
      <input
        type="date"
        value={from}
        onChange={(e) => onChange(e.target.value, to)}
        aria-label="开始日期"
        className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink outline-none focus:border-primary"
      />
      <span className="text-muted">至</span>
      <input
        type="date"
        value={to}
        onChange={(e) => onChange(from, e.target.value)}
        aria-label="结束日期"
        className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink outline-none focus:border-primary"
      />
      <div className="flex items-center gap-1">
        {(
          [
            ["today", "今天"],
            ["7d", "近7天"],
            ["30d", "近30天"],
            ["month", "本月"],
          ] as const
        ).map(([key, text]) => (
          <button
            key={key}
            type="button"
            onClick={() => applyPreset(key)}
            className="rounded-md border border-line bg-bg px-2 py-1 text-[11px] text-ink-soft transition-colors hover:border-primary hover:text-primary"
          >
            {text}
          </button>
        ))}
        {(from || to) && (
          <button
            type="button"
            onClick={() => onChange("", "")}
            className="rounded-md px-1.5 py-1 text-[11px] text-muted hover:text-ink"
          >
            清除时间
          </button>
        )}
      </div>
    </div>
  );
}
