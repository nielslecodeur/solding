"use client";

import { useState } from "react";
import type { Asset } from "@/lib/types";
import type { PhoenixMarketSnapshot } from "@/lib/phoenix/market";
import { isBaseline, pctVs, strikePct, utc } from "@/lib/format";
import { usePhoenixMarket, useNowSec } from "./MarketTicker";

/**
 * FundingClock: the market window as N hourly slots (6 or 24), one per Phoenix settlement that counts
 * (settlement time t with windowStart ≤ t < windowEnd, docs/RESOLUTION.md §3).
 *   before the window : the last N settled hours, "what this would have looked like"
 *   during            : slots fill as Phoenix prints settle; the accruing hour pulses with its live estimate
 *   after             : all slots final + result
 * Each slot is a small bar diverging from the strike line: up (mint, YES side) if the hour paid above the line,
 * down (fuchsia, NO side) if at or below it. Values in text inks; YES/NO always written out.
 */

interface Props {
  asset: Asset;
  strikeApr: number;
  windowStart: number;
  windowEnd: number;
  /** Settled prints from the server (any range); merged with the live Phoenix feed. apr = fraction. */
  prints: { ts: number; apr: number }[];
  /** Server time of the render (hydration-safe). */
  initialNow: number;
  /** Phoenix market: merge the live feed (settled prints + this hour's estimate). */
  live: boolean;
  initial: PhoenixMarketSnapshot | null;
  /** Final numbers once resolved on-chain. */
  resolution: { twapApr: number; outcome: "YES" | "NO" | "INVALID" } | null;
}

type SlotState = "settled" | "current" | "future" | "settling" | "missing" | "empty";
interface Slot {
  ts: number;
  apr: number | null;
  state: SlotState;
}

const H = 3600;
/** A print that has not appeared this long after its hour counts as missing (Phoenix publishes within seconds). */
const LATE = 20 * 60;
const BAR_HALF = 30; // px, max bar length either side of the strike line
const pctApr = (x: number) => `${(x * 100).toFixed(2)}%`;

export function FundingClock({ asset, strikeApr, windowStart, windowEnd, prints, initialNow, live, initial, resolution }: Props) {
  const snap = usePhoenixMarket(asset, live ? initial : null);
  const now = useNowSec(15_000) ?? initialNow;
  const [hover, setHover] = useState<number | null>(null);

  const n = Math.round((windowEnd - windowStart) / H);
  const byTs = new Map<number, number>();
  for (const p of prints) byTs.set(p.ts, p.apr);
  if (live && snap) for (const p of snap.settled) if (!byTs.has(p.ts)) byTs.set(p.ts, p.apr);
  const estimate = live && snap ? snap.fundingApr : null;

  const phase: "pre" | "live" | "done" = now < windowStart ? "pre" : now < windowEnd ? "live" : "done";
  const nextTs = Math.floor(now / H) * H + H;

  let slots: Slot[];
  if (phase === "pre") {
    const past = [...byTs].filter(([ts]) => ts <= now).sort((a, b) => a[0] - b[0]).slice(-n);
    slots = past.map(([ts, apr]) => ({ ts, apr, state: "settled" as const }));
    while (slots.length < n) slots.unshift({ ts: (slots[0]?.ts ?? nextTs) - H, apr: null, state: "empty" });
  } else {
    slots = Array.from({ length: n }, (_, i) => {
      const ts = windowStart + i * H;
      const apr = byTs.get(ts);
      if (apr !== undefined) return { ts, apr, state: "settled" as const };
      if (ts > now) return { ts, apr: ts === nextTs ? estimate : null, state: ts === nextTs ? ("current" as const) : ("future" as const) };
      return { ts, apr: null, state: now - ts < LATE ? ("settling" as const) : ("missing" as const) };
    });
  }

  const vals = slots.filter((s) => s.state === "settled").map((s) => s.apr as number);
  const count = vals.length;
  const sum = vals.reduce((a, x) => a + x, 0);
  const avg = count ? sum / count : null;
  const pending = slots.filter((s) => s.state === "current" || s.state === "future" || s.state === "settling").length;
  const missing = slots.filter((s) => s.state === "missing").length;
  const minCount = Math.ceil(0.8 * n);

  const finalAvg = phase === "done" && resolution ? resolution.twapApr : avg;
  const lead: "YES" | "NO" | null =
    phase === "done" && resolution ? (resolution.outcome === "YES" ? "YES" : "NO") : finalAvg === null ? null : finalAvg > strikeApr ? "YES" : "NO";
  const invalid = phase === "done" && (resolution ? resolution.outcome === "INVALID" : pending === 0 && count < minCount);

  // Break-even for the hours still to come (assumes they all print).
  const needed = phase === "live" && pending > 0 && count > 0 ? (strikeApr * (count + pending) - sum) / pending : null;

  // Bar scale: largest distance from the strike among visible values, floor 0.2 pp so tiny wiggles stay tiny.
  let dmax = 0.002;
  for (const s of slots) if (s.apr !== null) dmax = Math.max(dmax, Math.abs(s.apr - strikeApr));
  const barPx = (apr: number) => Math.max(2, (Math.abs(apr - strikeApr) / dmax) * BAR_HALF);

  const hs = hover !== null ? slots[hover] : null;
  const dense = n > 12;
  const labelEvery = dense ? 6 : 1;

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const last = slots.length - 1;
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

  const lineWord = isBaseline(strikeApr) ? "baseline" : "line";
  const sideWord = (apr: number) => (apr > strikeApr ? `above the ${lineWord} · YES side` : `at or below the ${lineWord} · NO side`);

  return (
    <section className="card relative overflow-hidden p-5 sm:p-6" data-testid="funding-clock" aria-label="Funding clock">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <div className="label-mono flex items-center gap-2">
            {phase === "live" && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-mint motion-safe:animate-pulse" />}
            Funding clock · {asset}-PERP settled prints
            {phase === "pre" && <span className="rounded-full border border-line-strong px-1.5 py-px text-[10px] text-zinc-300">preview</span>}
          </div>
          <div className="num mt-2 text-xl font-semibold tracking-tight text-white sm:text-2xl" data-testid="funding-clock-headline">
            {phase === "pre" ? (
              <>
                Last {n} h would have averaged <span className="font-mono">{avg === null ? "—" : pctVs(avg, strikeApr)}</span>
                <span className="text-zinc-500"> vs </span>
                <span className="font-mono">{strikePct(strikeApr)}</span> {lineWord}
              </>
            ) : phase === "live" ? (
              <>
                Hour <span className="font-mono">{count}/{n}</span>
                <span className="text-zinc-600"> · </span>running average <span className="font-mono">{avg === null ? "—" : pctVs(avg, strikeApr)}</span>
                <span className="text-zinc-500"> vs </span>
                <span className="font-mono">{strikePct(strikeApr)}</span> {lineWord}
              </>
            ) : (
              <>
                {count}/{n} hours final · average <span className="font-mono">{finalAvg === null ? "—" : pctVs(finalAvg, strikeApr)}</span>
                <span className="text-zinc-500"> vs </span>
                <span className="font-mono">{strikePct(strikeApr)}</span> {lineWord}
              </>
            )}
            {lead && (
              <span
                className={`ml-3 inline-flex translate-y-[-3px] items-center rounded-full px-2 py-0.5 align-middle font-mono text-[11px] font-semibold uppercase tracking-wider ${
                  lead === "YES" ? "bg-yes/15 text-yes" : "bg-no-mark/15 text-no"
                }`}
              >
                {phase === "pre" ? `would be ${lead}` : phase === "live" ? `${lead} leading` : invalid ? "INVALID → NO" : `result ${lead}`}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-sm text-zinc-400">
            {phase === "pre" ? (
              <>
                The real {n} hours start when trading closes ({utc(windowStart)}). Each slot below is one hourly Phoenix settlement.
              </>
            ) : phase === "live" ? (
              <>
                {pending} hour{pending === 1 ? "" : "s"} to go
                {missing > 0 && ` · ${missing} missing`}. Slots fill as Phoenix settles each hour.
              </>
            ) : (
              <>
                {resolution ? "Resolved on-chain from these prints." : "Window over: the result is being posted on-chain."}
                {missing > 0 && ` ${missing} hour${missing === 1 ? "" : "s"} missing (min ${minCount}/${n} needed).`}
              </>
            )}
          </p>
        </div>
        {needed !== null && (
          <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 sm:max-w-[260px]" data-testid="funding-clock-breakeven">
            <div className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">Break-even, next {pending} h</div>
            <div className="num mt-1 font-mono text-lg font-semibold text-white">{pctApr(needed)} APR</div>
            <div className="mt-0.5 text-xs leading-snug text-zinc-400">
              {avg !== null && avg > strikeApr
                ? `NO needs the remaining hours to average ${pctApr(needed)} or less.`
                : `YES needs the remaining hours to average above ${pctApr(needed)}.`}
            </div>
          </div>
        )}
      </div>

      {/* slots */}
      <div className="relative mt-6">
        <div
          className="relative grid gap-0.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
          tabIndex={0}
          role="group"
          aria-label={`${n} hourly funding slots versus the ${strikePct(strikeApr)} ${lineWord}. Use the arrow keys to read each hour.`}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
          onPointerLeave={() => setHover(null)}
        >
          {/* strike line across every slot */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-zinc-400/70" style={{ top: BAR_HALF + 6 }} />
          {slots.map((s, i) => (
            <div key={s.ts} className="min-w-0" onPointerEnter={() => setHover(i)}>
              <div
                className={`relative rounded-md transition-colors ${
                  hover === i ? "bg-white/[0.07]" : s.state === "current" ? "bg-brand-500/10" : s.state === "missing" ? "bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.06)_0_2px,transparent_2px_6px)]" : "bg-white/[0.025]"
                } ${s.state === "current" ? "ring-1 ring-inset ring-brand-400/70 motion-safe:animate-pulse" : ""}`}
                style={{ height: 2 * BAR_HALF + 12 }}
              >
                <SlotMark s={s} strikeApr={strikeApr} barPx={barPx} />
              </div>
              <div className={`num mt-1 truncate text-center font-mono text-[10px] ${dense ? "hidden lg:block" : ""} ${s.state === "settled" ? "text-zinc-300" : "text-zinc-600"}`}>
                {s.apr === null ? (s.state === "missing" ? "—" : " ") : (s.state === "current" ? "~" : "") + (s.apr * 100).toFixed(dense ? 1 : 2)}
              </div>
              <div className={`num mt-0.5 text-center font-mono text-[10px] text-zinc-500 ${i % labelEvery ? "invisible" : ""}`}>
                {hourLabel(s.ts, dense)}
              </div>
            </div>
          ))}
        </div>

        {/* tooltip */}
        {hs && (
          <div
            className="pointer-events-none absolute bottom-full z-20 mb-2 w-56 rounded-xl border border-line-strong bg-surface-2/95 px-3 py-2.5 text-xs shadow-xl shadow-black/50 backdrop-blur"
            style={(hover as number) / n > 0.5 ? { right: `${(1 - ((hover as number) + 1) / n) * 100}%` } : { left: `${((hover as number) / n) * 100}%` }}
            aria-live="polite"
          >
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              {phase === "pre" ? "" : `Hour ${(hover as number) + 1}/${n} · `}
              settles {utc(hs.ts)}
            </div>
            {hs.state === "settled" && hs.apr !== null ? (
              <>
                <div className="num mt-1 text-sm font-semibold text-white">{pctApr(hs.apr)} APR</div>
                <div className="num text-[11px] text-zinc-500">{((hs.apr / 8760) * 100).toFixed(5)}% paid that hour</div>
                <div className="mt-1 text-zinc-300">{sideWord(hs.apr)}</div>
              </>
            ) : hs.state === "current" ? (
              <div className="mt-1 text-zinc-300">
                Accruing now{hs.apr !== null && <> · estimate <span className="num font-semibold text-white">{pctApr(hs.apr)}</span></>}. Final when Phoenix settles at the hour.
              </div>
            ) : hs.state === "settling" ? (
              <div className="mt-1 text-zinc-300">Settled on Phoenix, waiting for the print.</div>
            ) : hs.state === "missing" ? (
              <div className="mt-1 text-zinc-300">Not published. Counts against the 80% coverage rule.</div>
            ) : hs.state === "empty" ? (
              <div className="mt-1 text-zinc-300">No data for this hour.</div>
            ) : (
              <div className="mt-1 text-zinc-300">Not settled yet.</div>
            )}
          </div>
        )}
      </div>

      {/* legend + source */}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-3 text-xs text-zinc-400">
        <Key swatch="h-2.5 w-2.5 rounded-sm bg-yes-mark">above the {lineWord} (YES side)</Key>
        <Key swatch="h-2.5 w-2.5 rounded-sm bg-no-mark">at or below (NO side)</Key>
        {phase === "live" && <Key swatch="h-2.5 w-2.5 rounded-sm ring-1 ring-inset ring-brand-400">this hour (estimate)</Key>}
        <Key swatch="w-3 border-t border-dashed border-zinc-400">{strikePct(strikeApr)} APR {lineWord}</Key>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">Data: Phoenix public API · hours in UTC</span>
      </div>

      <details className="mt-3 text-xs text-zinc-400">
        <summary className="w-fit cursor-pointer select-none py-3.5 text-zinc-500 transition-colors hover:text-zinc-300 sm:py-0">Show as table</summary>
        <table className="num mt-2 w-full max-w-md font-mono text-[11px]">
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="py-1 font-medium">Settlement (UTC)</th>
              <th className="py-1 text-right font-medium">APR</th>
              <th className="py-1 pl-4 font-medium">Side</th>
            </tr>
          </thead>
          <tbody>
            {slots.map((s) => (
              <tr key={s.ts} className="border-t border-line">
                <td className="py-1 text-zinc-300">{utc(s.ts, false)}</td>
                <td className="py-1 text-right text-zinc-100">{s.apr === null ? "—" : (s.state === "current" ? "~" : "") + pctApr(s.apr)}</td>
                <td className="py-1 pl-4">{s.state === "settled" && s.apr !== null ? (s.apr > strikeApr ? "YES" : "NO") : s.state}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function SlotMark({ s, strikeApr, barPx }: { s: Slot; strikeApr: number; barPx: (apr: number) => number }) {
  const mid = BAR_HALF + 6;
  if (s.apr === null) {
    if (s.state === "settling")
      return <span aria-hidden className="absolute left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-400 motion-safe:animate-ping" style={{ top: mid }} />;
    return null;
  }
  const up = s.apr > strikeApr;
  const h = barPx(s.apr);
  const est = s.state === "current";
  return (
    <span
      aria-hidden
      className={`absolute left-1/2 w-[calc(100%-4px)] max-w-[22px] -translate-x-1/2 ${up ? "rounded-t-[4px]" : "rounded-b-[4px]"} ${
        est ? "border border-dashed border-brand-400 bg-brand-500/20" : up ? "bg-yes-mark" : "bg-no-mark"
      }`}
      style={up ? { top: mid - h, height: h } : { top: mid, height: h }}
    />
  );
}

function Key({ swatch, children }: { swatch: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`inline-block ${swatch}`} />
      {children}
    </span>
  );
}

function hourLabel(ts: number, dense: boolean): string {
  const h = String(new Date(ts * 1000).getUTCHours()).padStart(2, "0");
  return dense ? `${h}h` : `${h}:00`;
}
