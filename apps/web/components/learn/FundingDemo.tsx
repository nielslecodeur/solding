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
  const y = (v: number) => 100 - ((Math.min(Math.max(v, LO), HI) - LO) / (HI - LO)) * 100;
  const mood = heat < 25 ? "More people betting on a fall" : heat < 55 ? "A calm market" : "Everyone piling into longs";

  return (
    <div className="card p-4 sm:p-5" data-testid="funding-demo">
      <label className="block text-sm font-medium" htmlFor="heat">
        Try it: how crowded is the “price goes up” side?
      </label>
      <input
        id="heat"
        type="range"
        min={0}
        max={100}
        value={heat}
        onChange={(e) => setHeat(Number(e.target.value))}
        className="mt-2 w-full accent-brand-600"
      />
      <div className="flex justify-between text-xs text-zinc-500">
        <span>quiet</span>
        <span className="font-medium text-zinc-700 dark:text-zinc-300">{mood}</span>
        <span>crowded</span>
      </div>

      <svg viewBox="0 0 240 100" className="mt-4 h-40 w-full" preserveAspectRatio="none" role="img" aria-label="24 hourly funding payments">
        {hours.map((v, i) => (
          <rect
            key={i}
            x={i * 10 + 1}
            width={8}
            y={y(v)}
            height={100 - y(v)}
            className={v > NORMAL_APR + 1e-9 ? "fill-orange-400/80" : v < NORMAL_APR - 1e-9 ? "fill-sky-400/80" : "fill-zinc-400/70"}
          />
        ))}
        <line x1={0} x2={240} y1={y(NORMAL_APR)} y2={y(NORMAL_APR)} className="stroke-zinc-800 dark:stroke-zinc-200" strokeWidth={0.8} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        <line x1={0} x2={240} y1={y(avg)} y2={y(avg)} className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
        <span>Bars: the 24 hourly payments</span>
        <span>
          <span className="mr-1 inline-block w-4 border-t-2 border-dashed border-zinc-700 align-middle dark:border-zinc-300" />
          normal level 10.95 %/yr
        </span>
        <span>
          <span className="mr-1 inline-block w-4 border-t-2 border-emerald-600 align-middle" />
          the 24-hour average
        </span>
      </div>

      <div
        className={`mt-4 rounded-lg px-4 py-3 ${
          yes ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100" : "bg-rose-50 text-rose-900 dark:bg-rose-500/10 dark:text-rose-100"
        }`}
      >
        <div className="text-lg font-bold">
          {yes ? "YES wins" : "NO wins"}: the average is {(avg * 100).toFixed(2)} %/yr
        </div>
        <div className="text-sm opacity-90">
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
