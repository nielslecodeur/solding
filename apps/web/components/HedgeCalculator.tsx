"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Asset, Venue } from "@/lib/types";
import { ASSETS, STRIKES, VENUES, VENUE_LABEL, WINDOWS } from "@/lib/constants";
import { cents, duration, pct, strikePct, usd } from "@/lib/format";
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

interface Props {
  markets: HedgeMarket[];
  rates: { venue: Venue; asset: Asset; apr: number }[];
  now: number;
}

const ZERO_STRIKE_SIZING = 0.05; // a 0% strike insures against negative funding; size it on 5% APR of notional

export function HedgeCalculator({ markets, rates, now }: Props) {
  const [venue, setVenue] = useState<Venue>("phoenix"); // markets exist on Phoenix only
  const [asset, setAsset] = useState<Asset>("SOL");
  const [notional, setNotional] = useState("100000");
  const [hours, setHours] = useState(24);
  const [strike, setStrike] = useState(0.1);

  const N = Math.max(0, Number(notional) || 0);
  const currentApr = rates.find((r) => r.venue === venue && r.asset === asset)?.apr ?? 0;

  const market = useMemo(
    () =>
      markets
        .filter((m) => m.venue === venue && m.asset === asset && m.windowHours === hours && Math.abs(m.strikeApr - strike) < 1e-9)
        .sort((a, b) => b.windowEnd - a.windowEnd)[0] ?? null, // most time left = most useful hedge
    [markets, venue, asset, hours, strike],
  );

  const yesPrice =
    market?.yesPrice ??
    modelYesProb({ strikeApr: strike, windowStart: now, windowEnd: now + hours * 3600, now, realizedApr: null, realizedHours: 0, currentApr });
  const noPrice = 1 - yesPrice;
  const yearFrac = hours / 8760;
  const sizingApr = strike > 0 ? strike : ZERO_STRIKE_SIZING;
  const shares = N * sizingApr * yearFrac;
  const cost = shares * noPrice;
  const expectedIncome = N * currentApr * yearFrac;

  const scenarios = useMemo(() => {
    const raw = [-0.1, 0, strike - 0.05, strike, strike + 0.05, Math.round(currentApr * 1000) / 1000, strike + 0.15];
    return [...new Set(raw.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  }, [strike, currentApr]);

  const sel =
    "mt-1.5 w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-100 normal-case tracking-normal font-sans transition-colors hover:border-line-strong focus:border-brand-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40";
  const tradeHref = market ? `/market/${market.id}?side=NO&amount=${Math.ceil(cost)}` : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="card space-y-4 p-5">
        <div className="label-mono">Your carry position</div>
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
            Asset
            <select className={sel} value={asset} onChange={(e) => setAsset(e.target.value as Asset)}>
              {ASSETS.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="label-mono block">
          Short perp notional (USD)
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
          <div className="label-mono">Protect funding below</div>
          <Seg options={STRIKES.map((k) => [strikePct(k), k])} value={strike} onChange={setStrike} />
        </div>
        <div className="num rounded-xl border border-line bg-surface-2 p-3 text-xs leading-relaxed text-zinc-400">
          {asset} funding on {VENUE_LABEL[venue]} now: <b className="font-semibold text-zinc-100">{pct(currentApr, 2)} APR</b>
          <br />
          Expected income over {hours}h at that rate: <b className="font-semibold text-mint">{usd(expectedIncome, 2)}</b>
        </div>
      </div>

      <div className="min-w-0 space-y-6">
        <div className="card p-5">
          <div className="label-mono">Your hedge</div>
          <div className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
            Buy <span className="num text-no">{shares.toFixed(2)} NO</span> on “{asset} {VENUE_LABEL[venue]} {hours}h TWAP &gt;{" "}
            {strikePct(strike)}”
          </div>
          <div className="num mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
            <Mini label="NO price" value={cents(noPrice)} sub={market ? "live pm-AMM quote" : "indicative"} />
            <Mini label="Cost" value={usd(cost, 2)} sub={expectedIncome > 0 ? `${((cost / expectedIncome) * 100).toFixed(0)}% of expected income` : "premium"} />
            <Mini label="Pays if TWAP ≤ strike" value={usd(shares, 2)} sub={`= ${pct(sizingApr, 0)} APR on notional`} />
            <Mini label="Income floor" value={usd(shares - cost, 2)} sub="if funding averages 0–strike" />
          </div>
          {strike === 0 && (
            <p className="mt-3 text-xs text-zinc-500">
              A 0% strike insures against funding turning negative (you would pay instead of earn). It is sized on {pct(ZERO_STRIKE_SIZING, 0)} APR
              of notional.
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {tradeHref ? (
              <Link
                href={tradeHref}
                className="inline-flex h-10 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink"
              >
                Buy NO for {usd(Math.ceil(cost))} →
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
            <div className="text-xs text-zinc-500">Funding income on {usd(N)} short, with and without the hedge (premium included).</div>
          </div>
          <table className="num w-full min-w-[520px] text-sm">
            <thead>
              <tr className="label-mono border-b border-line text-right">
                <th className="px-5 py-3 text-left font-medium">Funding TWAP</th>
                <th className="px-5 py-3 font-medium">Unhedged</th>
                <th className="px-5 py-3 font-medium">NO payout</th>
                <th className="px-5 py-3 font-medium">Hedged</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {scenarios.map((t) => {
                const income = N * t * yearFrac;
                const payout = t <= strike + 1e-12 ? shares : 0;
                const hedged = income + payout - cost;
                const isNow = Math.abs(t - Math.round(currentApr * 1000) / 1000) < 1e-9;
                return (
                  <tr
                    key={t}
                    className={`text-right ${isNow ? "bg-brand-500/10" : "hover:bg-surface-2"}`}
                  >
                    <td className={`px-5 py-2.5 text-left text-zinc-200 ${isNow ? "shadow-[inset_3px_0_0_var(--color-brand-500)]" : ""}`}>
                      {pct(t, 1)} APR
                      {isNow && <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-brand-400">≈ now</span>}
                      {Math.abs(t - strike) < 1e-9 && <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500">= strike</span>}
                    </td>
                    <td className={`px-5 py-2.5 ${income < 0 ? "text-no" : "text-zinc-300"}`}>{usd(income, 2)}</td>
                    <td className="px-5 py-2.5 text-zinc-500">{payout ? usd(payout, 2) : "—"}</td>
                    <td className={`px-5 py-2.5 font-semibold ${hedged < 0 ? "text-no" : "text-zinc-100"}`}>{usd(hedged, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-xs text-zinc-500">
            Shares ≈ notional × strike APR × {hours}/8,760. Cost at the current NO price, before price impact. Funding paid hourly by the venue;
            the NO share settles once, at resolution.
          </p>
        </div>
      </div>
    </div>
  );
}

function Seg<T extends number>({ options, value, onChange }: { options: [string, T][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="mt-1.5 flex gap-1 rounded-xl border border-line bg-surface-2 p-1">
      {options.map(([label, v]) => (
        <button
          key={label}
          onClick={() => onChange(v)}
          aria-pressed={v === value}
          className={`num flex-1 rounded-lg py-1.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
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
