"use client";

import { useEffect, useRef, useState } from "react";
import { localTime, pct, strikePct, utc } from "@/lib/format";

export interface ChartPoint {
  ts: number;
  apr: number;
  kind: "settled" | "predicted";
}

interface Props {
  points: ChartPoint[];
  strikeApr: number;
  windowStart: number;
  windowEnd: number;
  now: number;
  /** TWAP of the in-window settled samples (final if resolved, running otherwise). */
  twapApr: number | null;
  twapLabel: string;
  /** Word in front of the strike line ("normal", "line"). Default "line". */
  strikeLabel?: string;
}

const H = 280;
const M = { top: 24, right: 92, bottom: 28, left: 44 };
// Mark colors (validated on #0e0e11 with the dataviz validator: brand-400 vs mint-mark pass CVD + contrast).
// Text never wears these: labels and values use zinc text inks, with a short line key beside them.

export function FundingChart({ points, strikeApr, windowStart, windowEnd, now, twapApr, twapLabel, strikeLabel = "line" }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!points.length)
    return <div className="grid h-[280px] place-items-center rounded-xl border border-dashed border-line text-sm text-zinc-500">No funding data yet.</div>;

  const x0 = Math.min(points[0].ts, windowStart);
  const x1 = Math.max(points[points.length - 1].ts, windowEnd);
  let lo = Math.min(strikeApr, 0);
  let hi = strikeApr;
  for (const p of points) {
    if (p.apr < lo) lo = p.apr;
    if (p.apr > hi) hi = p.apr;
  }
  const pad = (hi - lo) * 0.08 || 0.02;
  lo -= pad;
  hi += pad;
  const step = niceStep((hi - lo) / 5);
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) ticks.push(Math.round(t * 1e6) / 1e6);

  const iw = w - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const sx = (t: number) => M.left + ((t - x0) / (x1 - x0)) * iw;
  const sy = (v: number) => M.top + (1 - (v - lo) / (hi - lo)) * ih;

  const settled = points.filter((p) => p.kind === "settled");
  const predicted = points.find((p) => p.kind === "predicted");
  const path = settled.map((p, i) => `${i ? "L" : "M"}${sx(p.ts).toFixed(1)},${sy(p.apr).toFixed(1)}`).join("");
  const lastSettled = settled[settled.length - 1];

  // x ticks: every 6h for short ranges, every 12h/24h otherwise, at UTC boundaries.
  const spanH = (x1 - x0) / 3600;
  const xStepH = spanH <= 36 ? 6 : spanH <= 80 ? 12 : 24;
  const xTicks: number[] = [];
  for (let t = Math.ceil(x0 / (xStepH * 3600)) * xStepH * 3600; t <= x1; t += xStepH * 3600) xTicks.push(t);
  const maxXTicks = Math.max(2, Math.floor(iw / 90));
  const xEvery = Math.ceil(xTicks.length / maxXTicks);

  const hp = hover !== null ? points[hover] : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = x0 + ((e.clientX - rect.left - M.left) / iw) * (x1 - x0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].ts - t) < Math.abs(points[best].ts - t)) best = i;
    setHover(best);
  };

  // Keyboard: same readout as hover. Arrows step hour by hour, Home/End jump to the ends.
  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    const last = points.length - 1;
    const next =
      e.key === "ArrowLeft" ? Math.max(0, (hover ?? last + 1) - 1)
      : e.key === "ArrowRight" ? Math.min(last, (hover ?? -1) + 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : e.key === "Escape" ? null
      : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setHover(next);
  };

  const wx0 = sx(windowStart);
  const wx1 = sx(windowEnd);
  const strikeY = sy(strikeApr);
  const twapEndX = Math.min(wx1, sx(lastSettled?.ts ?? windowEnd));
  const twapY = twapApr === null ? 0 : sy(twapApr);
  const inWindow = hp !== null && hp.ts >= windowStart && hp.ts < windowEnd;

  return (
    <div ref={ref} className="relative w-full min-w-0 select-none overflow-hidden">
      <svg
        width={w}
        height={H}
        className="block touch-pan-y rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
        tabIndex={0}
        role="img"
        aria-label={`Hourly funding, as a yearly rate, with the ${strikePct(strikeApr)} line and the hours that count. Use the arrow keys to read each hour.`}
      >
        {/* averaging window: a quiet purple wash with hairline edges */}
        <rect x={wx0} y={M.top} width={Math.max(wx1 - wx0, 0)} height={ih} className="fill-brand-500/[0.09]" />
        <line x1={wx0} x2={wx0} y1={M.top} y2={M.top + ih} className="stroke-brand-400/35" />
        <line x1={wx1} x2={wx1} y1={M.top} y2={M.top + ih} className="stroke-brand-400/35" />
        <text x={wx0 + 6} y={M.top - 9} className="fill-zinc-400 font-mono text-[10px] font-medium uppercase tracking-[0.12em]">
          hours that count
        </text>

        {/* grid + y axis: hairline, solid, recessive */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={M.left + iw} y1={sy(t)} y2={sy(t)} className={t === 0 ? "stroke-white/20" : "stroke-white/[0.06]"} strokeWidth={1} />
            <text x={M.left - 8} y={sy(t) + 3.5} textAnchor="end" className="num fill-zinc-500 font-mono text-[10px]">
              {(t * 100).toFixed(step < 0.01 ? 1 : 0)}%
            </text>
          </g>
        ))}
        {xTicks.map((t, i) =>
          i % xEvery ? null : (
            <text key={t} x={sx(t)} y={H - 8} textAnchor="middle" className="num fill-zinc-500 font-mono text-[10px]">
              {utc(t, false)}
            </text>
          ),
        )}

        {/* now */}
        {now > x0 && now < x1 && (
          <g>
            <line x1={sx(now)} x2={sx(now)} y1={M.top} y2={M.top + ih} className="stroke-white/25" strokeDasharray="2 3" />
            <text x={sx(now) - 5} y={M.top + ih - 6} textAnchor="end" className="fill-zinc-500 font-mono text-[10px] uppercase tracking-wider">
              now
            </text>
          </g>
        )}

        {/* strike (the line to beat): dashed reference, direct label at the right edge */}
        <line x1={M.left} x2={M.left + iw} y1={strikeY} y2={strikeY} className="stroke-zinc-300" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={M.left + iw + 8} y={strikeY + 4} className="num fill-zinc-300 font-mono text-[11px] font-medium">
          {strikeLabel} {strikePct(strikeApr)}
        </text>

        {/* funding line (2px, round joins) */}
        <path d={path} fill="none" className="stroke-brand-400" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {predicted && lastSettled && (
          <>
            <line
              x1={sx(lastSettled.ts)}
              y1={sy(lastSettled.apr)}
              x2={sx(predicted.ts)}
              y2={sy(predicted.apr)}
              className="stroke-brand-400"
              strokeWidth={2}
              strokeDasharray="3 3"
              strokeLinecap="round"
            />
            <circle cx={sx(predicted.ts)} cy={sy(predicted.apr)} r={4} className="fill-surface stroke-brand-400" strokeWidth={2} />
          </>
        )}

        {/* TWAP over the window */}
        {twapApr !== null && (
          <g>
            <line x1={wx0} x2={twapEndX} y1={twapY} y2={twapY} className="stroke-mint-mark" strokeWidth={2} strokeLinecap="round" />
            <circle cx={twapEndX} cy={twapY} r={4} className="fill-mint-mark stroke-surface" strokeWidth={2} />
            <text
              x={twapEndX + 8}
              y={twapY + (Math.abs(twapY - strikeY) < 14 ? (twapY > strikeY ? 14 : -6) : 4)}
              className="num fill-zinc-100 font-mono text-[11px] font-semibold"
            >
              {twapLabel} {pct(twapApr)}
            </text>
          </g>
        )}

        {/* crosshair */}
        {hp && (
          <g pointerEvents="none">
            <line x1={sx(hp.ts)} x2={sx(hp.ts)} y1={M.top} y2={M.top + ih} className="stroke-white/30" strokeWidth={1} />
            <circle cx={sx(hp.ts)} cy={sy(hp.apr)} r={4.5} className="fill-brand-400 stroke-surface" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hp && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-xl border border-line-strong bg-surface-2/95 px-3 py-2.5 text-xs shadow-xl shadow-black/50 backdrop-blur"
          style={sx(hp.ts) > w / 2 ? { right: w - sx(hp.ts) + 12 } : { left: sx(hp.ts) + 12 }}
          aria-live="polite"
        >
          <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            {localTime(hp.ts)} your time · {utc(hp.ts)}
          </div>
          <TipRow keyClass="bg-brand-400" value={`${pct(hp.apr, 2)}/yr`} label={hp.kind === "predicted" ? "this hour, estimate" : "paid"} strong />
          <div className="num pl-4 text-[11px] text-zinc-500">{((hp.apr / 8760) * 100).toFixed(5)}% that hour</div>
          {inWindow && twapApr !== null && <TipRow keyClass="bg-mint-mark" value={pct(twapApr)} label={twapLabel} />}
          <TipRow dashed value={strikePct(strikeApr)} label={strikeLabel === "normal" ? "normal level" : "line to beat"} />
        </div>
      )}
    </div>
  );
}

/** Tooltip row: short line key, value first (strong), series name after. */
function TipRow({ keyClass, dashed, value, label, strong }: { keyClass?: string; dashed?: boolean; value: string; label: string; strong?: boolean }) {
  return (
    <div className="mt-1 flex items-baseline gap-2">
      {dashed ? (
        <span className="w-2.5 shrink-0 -translate-y-[3px] border-t-[1.5px] border-dashed border-zinc-300" aria-hidden />
      ) : (
        <span className={`h-0.5 w-2.5 shrink-0 -translate-y-[3px] rounded-full ${keyClass}`} aria-hidden />
      )}
      <span className={`num ${strong ? "text-sm font-semibold text-white" : "font-medium text-zinc-200"}`}>{value}</span>
      <span className="text-zinc-500">{label}</span>
    </div>
  );
}

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
