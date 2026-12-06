"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Asset, Venue } from "@/lib/types";
import { ASSETS, STRIKES, VENUES, VENUE_LABEL, WINDOWS } from "@/lib/constants";
import { BASELINE_APR, SIDE_HEDGE, apr, cents, duration, perp, strikeApr, strikePct, usd } from "@/lib/format";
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
  const dir = pos === "long" ? -1 : 1; // net funding sign: longs pay positive funding, shorts receive it

  const market = useMemo(
    () =>
      markets
        .filter((m) => m.venue === venue && m.asset === asset && m.windowHours === hours && Math.abs(m.strikeApr - strike) < 1e-9)
        .sort((a, b) => a.windowStart - b.windowStart)[0] ?? null, // the next window to start = "your next 24h"
    [markets, venue, asset, hours, strike],
  );

  const yesPrice =
    market?.yesPrice ??
    modelYesProb({ strikeApr: strike, windowStart: now, windowEnd: now + hours * 3600, now, realizedApr: null, realizedHours: 0, currentApr });
  const { shares, price, cost, sizingApr } = hedgeSize(N, strike, hours, yesPrice, side);
  const yearFrac = hours / 8760;
  const expected = dir * N * currentApr * yearFrac; // + income (short) / - bill (long)
  const pays = (t: number) => (side === "NO" ? t <= strike + 1e-12 : t > strike + 1e-12);

  const scenarios = useMemo(() => {
    const raw =
      pos === "long"
        ? [0, strike - 0.05, strike, Math.round(currentApr * 1000) / 1000, strike + 0.05, 2 * BASELINE_APR, strike + 0.3]
        : [-0.1, 0, strike - 0.05, strike, strike + 0.05, Math.round(currentApr * 1000) / 1000, strike + 0.15];
    return [...new Set(raw.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  }, [pos, strike, currentApr]);

  const pickPos = (p: PerpSide) => {
    setPos(p);
    setStrike(PROTECTION[p].strike);
  };

  const sel =
    "mt-1.5 w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-100 normal-case tracking-normal font-sans transition-colors hover:border-line-strong focus:border-brand-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40";
  const tradeHref = market ? `/market/${market.id}?side=${side}&amount=${Math.max(1, Math.ceil(cost))}#trade` : null;
  const title = `${perp(asset)} funding > ${strikeApr(strike)} · ${hours}h`;
  const sideCls = side === "YES" ? "text-yes" : "text-no";
  const hotApr = 2 * BASELINE_APR;
  const hotBill = -N * hotApr * yearFrac;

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
          {pos === "long" ? "Funding you'd pay" : "Funding you'd earn"} over {hours}h at that rate:{" "}
          <b className={`font-semibold ${expected >= 0 ? "text-mint" : "text-no"}`}>{usd(Math.abs(expected), 2)}</b>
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
            <Mini label={`${side} price`} value={cents(price)} sub={market ? "live pm-AMM quote" : "indicative"} />
            <Mini
              label="Cost"
              value={usd(cost, 2)}
              sub={Math.abs(expected) > 0 ? `${((cost / Math.abs(expected)) * 100).toFixed(0)}% of ${pos === "long" ? "your bill" : "expected income"}` : "premium"}
            />
            <Mini label={side === "YES" ? "Pays if avg > strike" : "Pays if avg ≤ strike"} value={usd(shares, 2)} sub={`= ${strikeApr(sizingApr)} on notional`} />
            {pos === "long" ? (
              <Mini label={`Bill at ${apr(hotApr, 1)}`} value={usd(Math.abs(hotBill + shares - cost), 2)} sub={`hedged, vs ${usd(Math.abs(hotBill), 2)} unhedged`} />
            ) : (
              <Mini label="Income floor" value={usd(shares - cost, 2)} sub="if funding averages 0–strike" />
            )}
          </div>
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
                Protect with {side} for {usd(Math.max(1, Math.ceil(cost)))} →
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

        <div className="card overflow-x-auto">
          <div className="border-b border-line px-5 py-4">
            <div className="font-semibold">Payoff over the {hours}h window</div>
            <div className="text-xs text-zinc-500">
              Net funding on a {usd(N)} {pos} (+ earned, − paid), with and without the hedge (premium included).
            </div>
          </div>
          <table className="num w-full min-w-[520px] text-sm">
            <thead>
              <tr className="label-mono border-b border-line text-right">
                <th className="px-5 py-3 text-left font-medium">Funding average</th>
                <th className="px-5 py-3 font-medium">Unhedged</th>
                <th className="px-5 py-3 font-medium">{side} payout</th>
                <th className="px-5 py-3 font-medium">Hedged</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {scenarios.map((t) => {
                const net = dir * N * t * yearFrac;
                const payout = pays(t) ? shares : 0;
                const hedged = net + payout - cost;
                const isNow = Math.abs(t - Math.round(currentApr * 1000) / 1000) < 1e-9;
                return (
                  <tr key={t} className={`text-right ${isNow ? "bg-brand-500/10" : "hover:bg-surface-2"}`}>
                    <td className={`px-5 py-2.5 text-left text-zinc-200 ${isNow ? "shadow-[inset_3px_0_0_var(--color-brand-500)]" : ""}`}>
                      {apr(t, 1)}
                      {isNow && <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-brand-400">≈ now</span>}
                      {Math.abs(t - strike) < 1e-9 && <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500">= strike</span>}
                    </td>
                    <td className={`px-5 py-2.5 ${net < 0 ? "text-no" : "text-zinc-300"}`}>{usd(net, 2)}</td>
                    <td className="px-5 py-2.5 text-zinc-500">{payout ? usd(payout, 2) : "—"}</td>
                    <td className={`px-5 py-2.5 font-semibold ${hedged < 0 ? "text-no" : "text-zinc-100"}`}>{usd(hedged, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-xs text-zinc-500">
            Shares ≈ notional × strike APR × {hours}/8,760. Cost at the current {side} price, before price impact. Funding is paid hourly by the venue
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
          className={`num flex-1 rounded-lg px-1 py-1.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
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
