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
const M = { top: 22, right: 84, bottom: 28, left: 44 };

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

  if (!points.length) return <div className="grid h-[280px] place-items-center text-sm text-zinc-500">No funding data yet.</div>;

  const x0 = Math.min(points[0].ts, windowStart);
  const x1 = Math.max(points[points.length - 1].ts, windowEnd);
  const aprs = points.map((p) => p.apr);
  let lo = Math.min(...aprs, strikeApr, 0);
  let hi = Math.max(...aprs, strikeApr);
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

  const wx0 = sx(windowStart);
  const wx1 = sx(windowEnd);
  const strikeY = sy(strikeApr);

  return (
    <div ref={ref} className="relative w-full min-w-0 select-none overflow-hidden">
      <svg
        width={w}
        height={H}
        className="block touch-pan-y"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`Hourly funding, as a yearly rate, with the ${strikePct(strikeApr)} line and the hours that count`}
      >
        {/* averaging window */}
        <rect x={wx0} y={M.top} width={Math.max(wx1 - wx0, 0)} height={ih} className="fill-brand-500/10 dark:fill-brand-400/10" />
        <text x={wx0 + 6} y={M.top - 8} className="fill-brand-700 text-[11px] font-medium dark:fill-brand-400">
          hours that count
        </text>

        {/* grid + y axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={M.left}
              x2={M.left + iw}
              y1={sy(t)}
              y2={sy(t)}
              className={t === 0 ? "stroke-zinc-400 dark:stroke-zinc-600" : "stroke-zinc-200 dark:stroke-zinc-800"}
              strokeWidth={1}
            />
            <text x={M.left - 8} y={sy(t) + 4} textAnchor="end" className="num fill-zinc-500 text-[11px]">
              {(t * 100).toFixed(step < 0.01 ? 1 : 0)}%
            </text>
          </g>
        ))}
        {xTicks.map((t, i) =>
          i % xEvery ? null : (
            <text key={t} x={sx(t)} y={H - 8} textAnchor="middle" className="num fill-zinc-500 text-[11px]">
              {utc(t, false)}
            </text>
          ),
        )}

        {/* now */}
        {now > x0 && now < x1 && (
          <g>
            <line x1={sx(now)} x2={sx(now)} y1={M.top} y2={M.top + ih} className="stroke-zinc-400 dark:stroke-zinc-500" strokeDasharray="2 3" />
            <text x={sx(now) - 4} y={M.top + ih - 6} textAnchor="end" className="fill-zinc-500 text-[10px]">
              now
            </text>
          </g>
        )}

        {/* strike */}
        <line x1={M.left} x2={M.left + iw} y1={strikeY} y2={strikeY} className="stroke-zinc-700 dark:stroke-zinc-300" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={M.left + iw + 6} y={strikeY + 4} className="num fill-zinc-700 text-[11px] font-semibold dark:fill-zinc-300">
          {strikeLabel} {strikePct(strikeApr)}
        </text>

        {/* funding line */}
        <path d={path} fill="none" className="stroke-brand-600 dark:stroke-brand-400" strokeWidth={2} strokeLinejoin="round" />
        {predicted && lastSettled && (
          <>
            <line
              x1={sx(lastSettled.ts)}
              y1={sy(lastSettled.apr)}
              x2={sx(predicted.ts)}
              y2={sy(predicted.apr)}
              className="stroke-brand-600 dark:stroke-brand-400"
              strokeWidth={2}
              strokeDasharray="3 3"
            />
            <circle cx={sx(predicted.ts)} cy={sy(predicted.apr)} r={4} className="fill-white stroke-brand-600 dark:fill-zinc-900 dark:stroke-brand-400" strokeWidth={2} />
          </>
        )}

        {/* TWAP over the window */}
        {twapApr !== null && (
          <g>
            <line
              x1={wx0}
              x2={Math.min(wx1, sx(lastSettled?.ts ?? windowEnd))}
              y1={sy(twapApr)}
              y2={sy(twapApr)}
              className="stroke-emerald-600 dark:stroke-emerald-400"
              strokeWidth={2}
            />
            <text
              x={Math.min(wx1, sx(lastSettled?.ts ?? windowEnd)) + 6}
              y={sy(twapApr) + (Math.abs(sy(twapApr) - strikeY) < 14 ? (sy(twapApr) > strikeY ? 14 : -6) : 4)}
              className="num fill-emerald-700 text-[11px] font-semibold dark:fill-emerald-300"
            >
              {twapLabel} {pct(twapApr)}
            </text>
          </g>
        )}

        {/* hover */}
        {hp && (
          <g pointerEvents="none">
            <line x1={sx(hp.ts)} x2={sx(hp.ts)} y1={M.top} y2={M.top + ih} className="stroke-zinc-400 dark:stroke-zinc-500" />
            <circle cx={sx(hp.ts)} cy={sy(hp.apr)} r={4.5} className="fill-brand-600 stroke-white dark:fill-brand-400 dark:stroke-zinc-900" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hp && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-md dark:border-zinc-700 dark:bg-zinc-900"
          style={sx(hp.ts) > w / 2 ? { right: w - sx(hp.ts) + 12 } : { left: sx(hp.ts) + 12 }}
        >
          <div className="text-zinc-500">
            {localTime(hp.ts)} your time · {utc(hp.ts)}
          </div>
          <div className="num mt-0.5 text-sm font-semibold">{pct(hp.apr, 2)}/yr</div>
          <div className="text-zinc-500">
            {hp.kind === "predicted" ? "this hour, estimate" : "paid"} · {((hp.apr / 8760) * 100).toFixed(5)}% that hour
          </div>
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
