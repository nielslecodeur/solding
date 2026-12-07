"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Asset, Venue } from "@/lib/types";
import { ASSETS, STRIKES, VENUES, VENUE_LABEL, WINDOWS } from "@/lib/constants";
import { BASELINE_APR, SIDE_HEDGE, apr, cents, duration, fundingVerb, netFunding, perp, strikeApr, strikePct, usd } from "@/lib/format";
import { modelYesProb } from "@/lib/pricing";

export interface HedgeMarket {
  id: string;
  venue: Venue;
  asset: Asset;
  strikeApr: number;
  windowHours: number;
  windowStart: number;
  windowEnd: number;
  yesPrice: number;
}

/** Which way the trader is on the perp. Longs pay funding when it's positive; shorts (and carry) receive it. */
export type PerpSide = "long" | "short";

const ZERO_STRIKE_SIZING = 0.05; // a 0% strike insures against negative funding; size it on 5% APR of notional

/** Protection for each perp side: longs fear funding running hot (YES > strike), shorts fear it dropping (NO). */
export const PROTECTION: Record<PerpSide, { side: "YES" | "NO"; strike: number }> = {
  long: { side: "YES", strike: BASELINE_APR },
  short: { side: "NO", strike: 0.1 },
};

/**
 * Hedge sizing shared with <FundingCheck>: one share pays $1, and we buy a full window of funding at the strike:
 *   shares = notional × strike APR × hours / 8,760   (0 % strike: sized on 5 % APR)
 *   cost   = shares × price of the side bought
 * Long + YES: if funding averages above the strike, the payout refunds the window's funding up to the strike.
 * Short + NO: if funding averages at/below the strike, the payout replaces the carry income you expected.
 */
export function hedgeSize(notionalUsd: number, strike: number, hours: number, yesPrice: number, side: "YES" | "NO") {
  const sizingApr = strike > 0 ? strike : ZERO_STRIKE_SIZING;
  const shares = Math.max(0, notionalUsd) * sizingApr * (hours / 8760);
  const price = side === "YES" ? yesPrice : 1 - yesPrice;
  return { shares, price, cost: shares * price, sizingApr };
}

/** Best open market to hedge with: exact asset/strike/window first (the next window to start), then nearest strike, then 6h. */
export function pickHedgeMarket(markets: HedgeMarket[], venue: Venue, asset: Asset, strike: number, hours = 24): HedgeMarket | null {
  const pool = markets.filter((m) => m.venue === venue && m.asset === asset);
  for (const h of [hours, ...WINDOWS.filter((w) => w !== hours)]) {
    const inWindow = pool.filter((m) => m.windowHours === h);
    if (!inWindow.length) continue;
    return inWindow.sort((a, b) => Math.abs(a.strikeApr - strike) - Math.abs(b.strikeApr - strike) || a.windowStart - b.windowStart)[0];
  }
  return null;
}

interface Props {
  markets: HedgeMarket[];
  rates: { venue: Venue; asset: Asset; apr: number }[];
  now: number;
  /** Preselect the protection: long → YES, short/carry → NO (from /hedge?side=long|short). */
  initialSide?: PerpSide;
}

export function HedgeCalculator({ markets, rates, now, initialSide = "short" }: Props) {
  const [venue, setVenue] = useState<Venue>("phoenix"); // markets exist on Phoenix only
  const [asset, setAsset] = useState<Asset>("SOL");
  const [pos, setPos] = useState<PerpSide>(initialSide);
  const [notional, setNotional] = useState("100000");
  const [hours, setHours] = useState(24);
  const [strike, setStrike] = useState(PROTECTION[initialSide].strike);

  const side = PROTECTION[pos].side;
  const N = Math.max(0, Number(notional) || 0);
  const currentApr = rates.find((r) => r.venue === venue && r.asset === asset)?.apr ?? 0;

  // The live market to hedge with: same venue first; markets only exist on Phoenix, so another venue falls back to
  // the Phoenix market (a proxy: it settles on Phoenix funding). No market at all: model estimate, labelled as such.
  const market = useMemo(() => {
    const next = (v: Venue) =>
      markets
        .filter((m) => m.venue === v && m.asset === asset && m.windowHours === hours && Math.abs(m.strikeApr - strike) < 1e-9)
        .sort((a, b) => a.windowStart - b.windowStart)[0] ?? null; // the next window to start = "your next 24h"
    return next(venue) ?? next("phoenix");
  }, [markets, venue, asset, hours, strike]);
  const proxy = market !== null && market.venue !== venue;

  const yesPrice =
    market?.yesPrice ??
    modelYesProb({ strikeApr: strike, windowStart: now, windowEnd: now + hours * 3600, now, realizedApr: null, realizedHours: 0, currentApr });
  const { shares, price, cost, sizingApr } = hedgeSize(N, strike, hours, yesPrice, side);
  const net = (t: number) => netFunding(pos, t, N, hours); // + earned, − paid (same sign as the payoff table)
  const expected = net(currentApr);
  const verb = fundingVerb(expected);
  const pays = (t: number) => (side === "NO" ? t <= strike + 1e-12 : t > strike + 1e-12);

  // Exact values (the strike and the live rate are not rounded), so the "now" row matches the box on the left to
  // the cent and the strike row is the real strike. Near-duplicates (same 0.01 point) are dropped.
  const scenarios = useMemo(() => {
    const raw =
      pos === "long"
        ? [0, strike - 0.05, strike, currentApr, strike + 0.05, 2 * BASELINE_APR, strike + 0.3]
        : [-0.1, 0, strike - 0.05, strike, strike + 0.05, currentApr, strike + 0.15];
    const byKey = new Map<number, number>();
    for (const x of raw) {
      const k = Math.round(x * 10_000);
      if (!byKey.has(k) || x === currentApr || x === strike) byKey.set(k, x);
    }
    return [...byKey.values()].sort((a, b) => a - b);
  }, [pos, strike, currentApr]);

  const pickPos = (p: PerpSide) => {
    setPos(p);
    setStrike(PROTECTION[p].strike);
  };

  const sel =
    "mt-1.5 w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-100 normal-case tracking-normal font-sans transition-colors hover:border-line-strong focus:border-brand-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40";
  // What the button says is exactly what the trade slip opens with (cents, $1 minimum): no rounding up behind the scenes.
  const buyAmount = Math.max(1, Math.round(cost * 100) / 100);
  const tradeHref = market ? `/market/${market.id}?side=${side}&amount=${buyAmount.toFixed(2)}#trade` : null;
  const title = `${perp(asset)} funding > ${strikeApr(strike)} · ${hours}h`;
  const sideCls = side === "YES" ? "text-yes" : "text-no";
  const hotApr = 2 * BASELINE_APR;
  const hotBill = net(hotApr);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="card space-y-4 p-5">
        <div className="label-mono">Your perp position</div>
        <div>
          <div className="label-mono">Side</div>
          <Seg
            options={[
              ["Long · pays", "long"],
              ["Short / carry · earns", "short"],
            ]}
            value={pos}
            onChange={pickPos}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="label-mono block">
            Venue
            <select className={sel} value={venue} onChange={(e) => setVenue(e.target.value as Venue)}>
              {VENUES.map((v) => (
                <option key={v} value={v}>
                  {VENUE_LABEL[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="label-mono block">
            Market
            <select className={sel} value={asset} onChange={(e) => setAsset(e.target.value as Asset)}>
              {ASSETS.map((a) => (
                <option key={a} value={a}>
                  {perp(a)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="label-mono block">
          {pos === "long" ? "Long" : "Short"} notional (USD)
          <input
            inputMode="numeric"
            className={`${sel} num text-base font-semibold`}
            value={notional}
            onChange={(e) => setNotional(e.target.value.replace(/[^0-9.]/g, ""))}
          />
        </label>
        <div>
          <div className="label-mono">Window</div>
          <Seg options={WINDOWS.map((w) => [`${w}h`, w])} value={hours} onChange={setHours} />
        </div>
        <div>
          <div className="label-mono">{pos === "long" ? "Protect funding above" : "Protect funding below"}</div>
          <Seg options={STRIKES.map((k) => [strikePct(k), k])} value={strike} onChange={setStrike} />
        </div>
        <div className="num rounded-xl border border-line bg-surface-2 p-3 text-xs leading-relaxed text-zinc-400">
          {perp(asset)} funding on {VENUE_LABEL[venue]} now: <b className="font-semibold text-zinc-100">{apr(currentApr)}</b>
          <br />
          {verb === "pay" ? "Funding you'd pay" : verb === "earn" ? "Funding you'd earn" : "Funding"} over {hours}h at that rate:{" "}
          <b className={`font-semibold ${verb === "pay" ? "text-no" : verb === "earn" ? "text-mint" : "text-zinc-100"}`}>{usd(Math.abs(expected), 2)}</b>
          {verb && currentApr < 0 && <span className="block text-zinc-500">Funding is negative: shorts pay longs right now.</span>}
        </div>
      </div>

      <div className="min-w-0 space-y-6">
        <div className="card p-5">
          <div className="label-mono">
            Your hedge · <span className={sideCls}>{side}</span> {side === "YES" ? SIDE_HEDGE.yes : SIDE_HEDGE.no}
          </div>
          <div className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
            Buy <span className={`num ${sideCls}`}>{shares.toFixed(2)} {side}</span> on “{title}”
          </div>
          <p className="mt-1.5 text-sm text-zinc-400">
            {pos === "long"
              ? `Pays ${usd(shares, 2)} if ${perp(asset)} funding averages above ${strikeApr(strike)} over the ${hours}h: a refund of ${hours}h of your funding bill at ${strikeApr(sizingApr)}.`
              : `Pays ${usd(shares, 2)} if ${perp(asset)} funding averages ${strikeApr(strike)} or less over the ${hours}h: it replaces the carry income you were counting on.`}
          </p>
          <div className="num mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
            <Mini
              label={`${side} price`}
              value={cents(price)}
              sub={market ? (proxy ? "live price · Phoenix market" : "live pm-AMM price") : "estimate · no live market"}
            />
            <Mini
              label="Cost"
              value={usd(cost, 2)}
              sub={verb ? `${((cost / Math.abs(expected)) * 100).toFixed(0)}% of ${verb === "pay" ? "your funding bill" : "expected income"}` : "premium"}
            />
            <Mini
              label={side === "YES" ? `Pays if above ${strikePct(strike)}` : `Pays if ${strikePct(strike)} or less`}
              value={usd(shares, 2)}
              sub={`= ${strikeApr(sizingApr)} on notional`}
            />
            {pos === "long" ? (
              <Mini label={`Net at ${apr(hotApr, 1)}`} value={usd(hotBill + shares - cost, 2)} sub={`hedged, vs ${usd(hotBill, 2)} unhedged`} />
            ) : (
              <Mini label="Income floor" value={usd(shares - cost, 2)} sub={`if funding averages 0–${strikePct(strike)}`} />
            )}
          </div>
          {!market && (
            <p className="mt-3 text-xs text-zinc-500">
              No live market for this combination: the price above is our model&apos;s estimate, not a quote.
            </p>
          )}
          {proxy && (
            <p className="mt-3 text-xs text-zinc-500">
              Solding markets settle on Phoenix funding. This uses the live Phoenix {perp(asset)} market: it protects your {VENUE_LABEL[venue]}{" "}
              funding only as far as the two rates move together.
            </p>
          )}
          {strike === 0 && (
            <p className="mt-3 text-xs text-zinc-500">
              A 0% strike insures against funding turning negative (you would pay instead of earn). It is sized on {strikeApr(ZERO_STRIKE_SIZING)} of
              notional.
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {tradeHref ? (
              <Link
                href={tradeHref}
                className="inline-flex h-10 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink"
              >
                Protect with {side} for {usd(buyAmount, 2)}
                {buyAmount > cost + 0.005 ? " (minimum)" : ""} →
              </Link>
            ) : (
              <span className="rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-400">
                No open market for this combination yet — the keeper lists new windows as they come up.
              </span>
            )}
            {market && (
              <span className="font-mono text-xs text-zinc-500">
                {market.windowStart > now ? `window starts in ${duration(market.windowStart - now)}` : `window ends in ${duration(market.windowEnd - now)}`}
              </span>
            )}
          </div>
        </div>

        <div className="card">
          <div className="border-b border-line px-4 py-4 sm:px-5">
            <div className="font-semibold">Payoff over the {hours}h window</div>
            <div className="text-xs text-zinc-500">
              Net funding on a {usd(N)} {pos} (+ earned, − paid), with and without the hedge (premium included).
            </div>
          </div>
          {/* Fits 390px: tight cells and tags under the rate on mobile; still scrolls sideways if a value is huge. */}
          <div className="overflow-x-auto">
            <table className="num w-full text-xs sm:text-sm">
              <thead>
                <tr className="label-mono border-b border-line text-right">
                  <th className="px-2.5 py-3 text-left font-medium sm:px-5">Funding average</th>
                  <th className="px-2.5 py-3 font-medium sm:px-5">Unhedged</th>
                  <th className="px-2.5 py-3 font-medium sm:px-5">{side} payout</th>
                  <th className="px-2.5 py-3 font-medium sm:px-5">Hedged</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {scenarios.map((t) => {
                  const unhedged = net(t);
                  const payout = pays(t) ? shares : 0;
                  const hedged = unhedged + payout - cost;
                  const isNow = t === currentApr;
                  const neg = (x: number) => Math.round(x * 100) < 0; // what usd(x, 2) prints as negative
                  return (
                    <tr key={t} className={`text-right ${isNow ? "bg-brand-500/10" : "hover:bg-surface-2"}`}>
                      <td className={`whitespace-nowrap px-2.5 py-2.5 text-left text-zinc-200 sm:px-5 ${isNow ? "shadow-[inset_3px_0_0_var(--color-brand-500)]" : ""}`}>
                        {`${+(t * 100).toFixed(2)}% APR`}
                        {isNow && <span className="block font-mono text-[10px] uppercase tracking-wider text-brand-400 sm:ml-2 sm:inline sm:text-[11px]">≈ now</span>}
                        {Math.abs(t - strike) < 1e-9 && (
                          <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500 sm:ml-2 sm:inline sm:text-[11px]">= your line</span>
                        )}
                      </td>
                      <td className={`px-2.5 py-2.5 sm:px-5 ${neg(unhedged) ? "text-no" : "text-zinc-300"}`}>{usd(unhedged, 2)}</td>
                      <td className="px-2.5 py-2.5 text-zinc-500 sm:px-5">{payout ? usd(payout, 2) : "—"}</td>
                      <td className={`px-2.5 py-2.5 font-semibold sm:px-5 ${neg(hedged) ? "text-no" : "text-zinc-100"}`}>{usd(hedged, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-4 py-3 text-xs text-zinc-500 sm:px-5">
            Shares ≈ notional × your line ({strikeApr(sizingApr)}) × {hours}/8,760. Cost at the current {side} price, before price impact. Funding is paid hourly by the venue
            (positive funding: longs pay shorts); the {side} share settles once, at the end of the window. Play money (devnet).
          </p>
        </div>
      </div>
    </div>
  );
}

function Seg<T extends number | string>({ options, value, onChange }: { options: [string, T][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="mt-1.5 flex gap-1 rounded-xl border border-line bg-surface-2 p-1">
      {options.map(([label, v]) => (
        <button
          key={label}
          onClick={() => onChange(v)}
          aria-pressed={v === value}
          className={`num min-h-11 flex-1 rounded-lg px-1 py-1.5 font-mono text-xs transition-colors sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
            v === value ? "bg-white font-semibold text-ink" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Mini({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-surface px-3.5 py-3">
      <div className="label-mono">{label}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight text-zinc-100">{value}</div>
      <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>
    </div>
  );
}
