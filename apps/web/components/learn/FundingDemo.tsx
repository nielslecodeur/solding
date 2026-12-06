"use client";

import { useState } from "react";
import { NORMAL_APR } from "@/lib/format";

// Fixed pseudo-random wiggle per hour, so the demo is stable between renders.
const WIGGLE = [0.3, -0.5, 0.8, 0.1, -0.2, 0.6, -0.7, 0.4, 0.0, -0.3, 0.9, -0.1, 0.5, -0.6, 0.2, 0.7, -0.4, 0.1, -0.8, 0.3, 0.6, -0.2, 0.0, 0.4];
const LO = 0.06;
const HI = 0.18;

/** "Drag how crowded the longs are" → 24 hourly bars, their average vs the normal level, and who wins. */
export function FundingDemo() {
  const [heat, setHeat] = useState(70);
  // Three regimes, like Phoenix: leaning short (below normal), calm (pinned at the floor = normal), hot (above).
  const hours = WIGGLE.map((w) => {
    if (heat < 25) return 0.09 + (heat / 25) * 0.015 + w * 0.006;
    if (heat < 55) return NORMAL_APR;
    return Math.max(NORMAL_APR, NORMAL_APR + ((heat - 55) / 45) * 0.05 + w * 0.012);
  });
  const avg = hours.reduce((a, b) => a + b, 0) / hours.length;
  const yes = avg > NORMAL_APR + 1e-12;
  // % from the top of the plot.
  const y = (v: number) => 100 - ((Math.min(Math.max(v, LO), HI) - LO) / (HI - LO)) * 100;
  const mood = heat < 25 ? "More people betting on a fall" : heat < 55 ? "A calm market" : "Everyone piling into longs";

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6" data-testid="funding-demo">
      <label className="block text-sm font-medium text-white" htmlFor="heat">
        Try it: how crowded is the “price goes up” side?
      </label>
      <input
        id="heat"
        type="range"
        min={0}
        max={100}
        value={heat}
        onChange={(e) => setHeat(Number(e.target.value))}
        className="mt-3 w-full cursor-pointer accent-brand-500"
      />
      <div className="mt-1 flex justify-between gap-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500">
        <span>quiet</span>
        <span className="text-center normal-case tracking-normal text-zinc-200">{mood}</span>
        <span>crowded</span>
      </div>

      {/* 24 bars on a diverging scale (calm / normal / hot), the normal level dashed, the average solid. */}
      <div className="relative mt-6 h-40 border-b border-line-strong" role="img" aria-label="24 hourly funding payments">
        <div className="absolute inset-0 flex items-end gap-0.5">
          {hours.map((v, i) => (
            // Full-height column = hit target larger than the bar, for the hover tooltip.
            <div key={i} className="flex h-full flex-1 items-end" title={`Hour ${i + 1}: ${(v * 100).toFixed(2)} %/yr`}>
              <div
                className={`w-full rounded-t-[4px] transition-[height] duration-200 motion-reduce:transition-none ${
                  v > NORMAL_APR + 1e-9 ? "bg-hot" : v < NORMAL_APR - 1e-9 ? "bg-calm" : "bg-normal"
                }`}
                style={{ height: `${100 - y(v)}%` }}
              />
            </div>
          ))}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-300" style={{ top: `${y(NORMAL_APR)}%` }} />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 h-0.5 -translate-y-1/2 bg-white ring-2 ring-surface transition-[top] duration-200 motion-reduce:transition-none"
          style={{ top: `${y(avg)}%` }}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-zinc-400">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="flex gap-px">
            <span className="h-2.5 w-1.5 rounded-t-[2px] bg-calm" />
            <span className="h-2.5 w-1.5 rounded-t-[2px] bg-normal" />
            <span className="h-2.5 w-1.5 rounded-t-[2px] bg-hot" />
          </span>
          Bars: the 24 hourly payments
        </span>
        <span className="inline-flex items-center">
          <span aria-hidden className="mr-1.5 inline-block w-4 border-t-2 border-dashed border-zinc-300" />
          normal level 10.95 %/yr
        </span>
        <span className="inline-flex items-center">
          <span aria-hidden className="mr-1.5 inline-block w-4 border-t-2 border-white" />
          the 24-hour average
        </span>
      </div>

      <div className={`mt-5 rounded-xl border px-4 py-3.5 ${yes ? "border-yes/25 bg-yes/10" : "border-no-mark/30 bg-no-mark/10"}`}>
        <div className="text-lg font-semibold tracking-tight text-white">
          <span className={yes ? "text-yes" : "text-no"}>{yes ? "YES wins" : "NO wins"}</span>: the average is{" "}
          <span className="num">{(avg * 100).toFixed(2)} %/yr</span>
        </div>
        <div className="mt-0.5 text-sm text-zinc-300">
          {yes
            ? "Funding ran above the normal level, so “Will traders pay more than normal?” is YES."
            : Math.abs(avg - NORMAL_APR) < 1e-9
              ? "Funding sat exactly at the normal level all day. Exactly normal is not “more than normal”, so NO."
              : "Funding stayed below the normal level, so NO."}
        </div>
      </div>
    </div>
  );
}
