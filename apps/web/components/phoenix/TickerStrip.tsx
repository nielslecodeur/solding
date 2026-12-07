"use client";
// Slim global strip under the header: Phoenix SOL / BTC / ETH-PERP mark + 24 h change + current funding APR.
// Contract (keep stable): export function TickerStrip() — no props. Reads the shared live store in ./MarketTicker
// (polls /api/phoenix/market/all every 20 s, server-cached ~15 s, one upstream call for all three markets; pauses
// while the tab is hidden). Gauges and the market ticker read the same store: one funding number per screen.
import Link from "next/link";
import { fmtPrice, fmtSignedPct, usePhoenixTickers } from "./MarketTicker";

const ORDER = ["SOL", "BTC", "ETH"] as const;

export function TickerStrip() {
  const { tickers: byAsset, down } = usePhoenixTickers();
  const rows = byAsset.size ? byAsset : null;

  return (
    <div className="border-b border-line bg-surface/60" data-testid="ticker-strip">
      <div className="mx-auto flex h-9 max-w-6xl items-center gap-5 overflow-x-auto px-4 font-mono text-[11px] [scrollbar-width:none]">
        <span className="flex shrink-0 items-center gap-1.5 font-medium uppercase tracking-[0.12em] text-zinc-500">
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${rows && !down ? "bg-mint motion-safe:animate-pulse" : "bg-zinc-600"}`} />
          Phoenix perps
        </span>
        {ORDER.map((a) => {
          const r = byAsset.get(a);
          return (
            <Link
              key={a}
              href={`/?asset=${a}`}
              className="group flex shrink-0 items-baseline gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              title={`${a}-PERP on Phoenix: see ${a} funding markets`}
            >
              <span className="font-semibold text-zinc-100 group-hover:text-white">{a}-PERP</span>
              <span className="num text-zinc-300">{r ? fmtPrice(r.mark) : "—"}</span>
              {r?.change24h != null && <span className={`num ${r.change24h >= 0 ? "text-yes" : "text-no"}`}>{fmtSignedPct(r.change24h, 1)}</span>}
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-500">funding</span>
              <span className="num font-semibold text-zinc-100">{r ? `${(r.fundingApr * 100).toFixed(2)}%` : "—"}</span>
              <span className="text-zinc-500">APR</span>
            </Link>
          );
        })}
        <span className="ml-auto hidden shrink-0 uppercase tracking-[0.12em] text-zinc-600 md:inline">{down ? "Phoenix API unreachable" : "Data: Phoenix public API"}</span>
      </div>
    </div>
  );
}
