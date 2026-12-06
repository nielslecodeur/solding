"use client";
// Slim global strip under the header: Phoenix SOL / BTC / ETH-PERP mark + 24 h change + current funding APR.
// Contract (keep stable): export function TickerStrip() — no props. Polls /api/phoenix/market/all every 30 s
// (server-cached ~15 s, one upstream call for all three markets); pauses while the tab is hidden.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PhoenixTicker } from "@/lib/phoenix/market";
import { fmtPrice, fmtSignedPct } from "./MarketTicker";

const POLL_MS = 30_000;
const ORDER = ["SOL", "BTC", "ETH"] as const;

export function TickerStrip() {
  const [rows, setRows] = useState<PhoenixTicker[] | null>(null);
  const [down, setDown] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/phoenix/market/all", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as { markets: PhoenixTicker[] };
        if (alive) {
          setRows(j.markets);
          setDown(false);
        }
      } catch {
        if (alive) setDown(true);
      }
    };
    void load();
    const t = setInterval(load, POLL_MS);
    const onVis = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const byAsset = new Map((rows ?? []).map((r) => [r.asset, r]));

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
