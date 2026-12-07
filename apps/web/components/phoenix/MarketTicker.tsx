"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Asset } from "@/lib/types";
import type { PhoenixMarketSnapshot, PhoenixTicker } from "@/lib/phoenix/market";

// ---------------------------------------------------------------------------------------------------------------
// Shared live store: ONE live Phoenix funding number per asset for the whole page. The ticker strip (all three
// markets, /api/phoenix/market/all), the market ticker + funding clock (one market + history, /api/phoenix/market/<sym>)
// and the live gauges all read it, and whichever poll lands last (newest Phoenix timestamp) updates every reader, so
// one screen never shows two funding numbers. Polls every 20 s while something is mounted and the tab is visible.
// ---------------------------------------------------------------------------------------------------------------

const POLL_MS = 20_000;

// ---- per-asset snapshots (ticker + 48 h of settled prints) ----

interface Store {
  snap: PhoenixMarketSnapshot | null;
  subs: Set<() => void>;
  timer: ReturnType<typeof setInterval> | null;
}
const stores = new Map<string, Store>();

function storeFor(asset: Asset): Store {
  let s = stores.get(asset);
  if (!s) stores.set(asset, (s = { snap: null, subs: new Set(), timer: null }));
  return s;
}

// ---- latest ticker per asset (newest wins, fed by both endpoints) ----

let tickers: ReadonlyMap<string, PhoenixTicker> = new Map();
let tickersDown = false;
const tickerSubs = new Set<() => void>();
let allTimer: ReturnType<typeof setInterval> | null = null;

/** Newer = later Phoenix timestamp; same timestamp = same upstream stats (server-cached), nothing to do. */
const newer = (a: PhoenixTicker, b: PhoenixTicker | undefined) => !b || a.ts > b.ts;

/** Feed tickers into the shared store; also refresh the ticker fields of any per-asset snapshot. */
function publish(rows: PhoenixTicker[]) {
  let next: Map<string, PhoenixTicker> | null = null;
  for (const t of rows) {
    if (!newer(t, (next ?? tickers).get(t.asset))) continue;
    next ??= new Map(tickers);
    next.set(t.asset, t);
    const s = stores.get(t.asset);
    if (s?.snap && newer(t, s.snap)) {
      const { settled } = s.snap;
      s.snap = { ...s.snap, ...pickTicker(t), settled };
      s.subs.forEach((f) => f());
    }
  }
  if (next) {
    tickers = next;
    tickerSubs.forEach((f) => f());
  }
}

/** Only the PhoenixTicker fields (drops `settled` when given a full snapshot). */
function pickTicker(t: PhoenixTicker): PhoenixTicker {
  const { asset, symbol, ts, mark, index, premium, change24h, oiBase, oiUsd, volume24hUsd, fundingHourly, fundingApr, fundingIntervalSec, nextFundingTs } = t;
  return { asset, symbol, ts, mark, index, premium, change24h, oiBase, oiUsd, volume24hUsd, fundingHourly, fundingApr, fundingIntervalSec, nextFundingTs };
}

const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

async function refreshAll() {
  if (hidden()) return;
  try {
    const res = await fetch("/api/phoenix/market/all", { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const j = (await res.json()) as { markets: PhoenixTicker[] };
    const wasDown = tickersDown;
    tickersDown = false;
    publish(j.markets.map(pickTicker));
    if (wasDown) tickerSubs.forEach((f) => f());
  } catch {
    if (!tickersDown) {
      tickersDown = true;
      tickerSubs.forEach((f) => f());
    }
  }
}

const onVisible = () => !hidden() && void refreshAll();

function subscribeTickers(cb: () => void) {
  tickerSubs.add(cb);
  if (!allTimer) {
    void refreshAll();
    allTimer = setInterval(() => void refreshAll(), POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    tickerSubs.delete(cb);
    if (!tickerSubs.size && allTimer) {
      clearInterval(allTimer);
      allTimer = null;
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

const EMPTY: ReadonlyMap<string, PhoenixTicker> = new Map();

/** Live SOL / BTC / ETH tickers (the global strip). `down` = the last poll failed. */
export function usePhoenixTickers(): { tickers: ReadonlyMap<string, PhoenixTicker>; down: boolean } {
  const t = useSyncExternalStore(subscribeTickers, () => tickers, () => EMPTY);
  const down = useSyncExternalStore(subscribeTickers, () => tickersDown, () => false);
  return { tickers: t, down };
}

/**
 * Live funding APR for one Phoenix market, the same number the ticker strip shows. `initial` (server-rendered, may
 * be a minute old) is shown until the first live read, and during hydration.
 */
export function useLiveFundingApr(asset: Asset, initial: number | null): number | null {
  return useSyncExternalStore(
    subscribeTickers,
    () => tickers.get(asset)?.fundingApr ?? initial,
    () => initial,
  );
}

async function refresh(asset: Asset) {
  if (hidden()) return;
  try {
    const res = await fetch(`/api/phoenix/market/${asset}`, { cache: "no-store" });
    if (!res.ok) return;
    const s = storeFor(asset);
    const snap = (await res.json()) as PhoenixMarketSnapshot;
    // An older ticker than the one already shown (strip polled in between) keeps the newer ticker fields.
    const cur = tickers.get(asset);
    s.snap = cur && newer(cur, snap) ? { ...snap, ...cur, settled: snap.settled } : snap;
    s.subs.forEach((f) => f());
    publish([pickTicker(snap)]);
  } catch {
    /* keep the last snapshot */
  }
}

function subscribe(asset: Asset, cb: () => void) {
  const s = storeFor(asset);
  s.subs.add(cb);
  if (!s.timer) {
    if (!s.snap) void refresh(asset);
    s.timer = setInterval(() => void refresh(asset), POLL_MS);
  }
  return () => {
    s.subs.delete(cb);
    if (!s.subs.size && s.timer) {
      clearInterval(s.timer);
      s.timer = null;
    }
  };
}

/** Live Phoenix snapshot for one market. `initial` (server-rendered) seeds the store and is used for hydration. */
export function usePhoenixMarket(asset: Asset, initial: PhoenixMarketSnapshot | null = null): PhoenixMarketSnapshot | null {
  const s = storeFor(asset);
  if (!s.snap && initial) {
    const cur = tickers.get(asset); // the strip may already hold a newer print: never show an older funding number
    s.snap = cur && newer(cur, initial) ? { ...initial, ...cur, settled: initial.settled } : initial;
  }
  return useSyncExternalStore(
    (cb) => subscribe(asset, cb),
    () => s.snap ?? initial,
    () => initial,
  );
}

/** Seconds clock that ticks every `everyMs` on the client; `null` during SSR/hydration. */
export function useNowSec(everyMs = 1000): number | null {
  return useSyncExternalStore(
    (cb) => {
      const t = setInterval(cb, everyMs);
      return () => clearInterval(t);
    },
    () => Math.floor(Date.now() / everyMs) * (everyMs / 1000),
    () => null,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Formatting (terminal style)
// ---------------------------------------------------------------------------------------------------------------

export function fmtPrice(x: number): string {
  const d = x >= 1000 ? 1 : x >= 100 ? 2 : x >= 1 ? 3 : 5;
  return x.toLocaleString("en-US", { minimumFractionDigits: d === 1 ? 0 : 2, maximumFractionDigits: d });
}
export const fmtSignedPct = (x: number, digits = 2) => `${x > 0 ? "+" : x < 0 ? "−" : "±"}${Math.abs(x * 100).toFixed(digits)}%`;
export function fmtUsdCompact(x: number): string {
  if (x >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (x >= 1e6) return `$${(x / 1e6).toFixed(2)}M`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(1)}K`;
  return `$${x.toFixed(0)}`;
}
export function mmss(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------------------------------------------
// MarketTicker: dense perps-terminal strip for the top of a market page.
//   SOL-PERP · PHOENIX | Mark 61.03 | Index 61.03 | Premium ±0.00% | OI $1.46M | Funding 11.11% APR | Next funding 15:29
// ---------------------------------------------------------------------------------------------------------------

export function MarketTicker({ asset, initial, phoenixUrl }: { asset: Asset; initial: PhoenixMarketSnapshot | null; phoenixUrl: string }) {
  const m = usePhoenixMarket(asset, initial);
  const now = useNowSec(1000);
  const interval = m?.fundingIntervalSec ?? 3600;
  // Countdown from the local clock (robust to a stale snapshot): next hourly boundary.
  const next = now === null ? null : Math.floor(now / interval) * interval + interval;

  useEffect(() => {
    // Right after a settlement, fetch once more so the new print shows up without waiting a full poll.
    if (next !== null && now !== null && next - now === interval - 45) void refresh(asset);
  }, [now, next, interval, asset]);

  const premiumTone = !m ? "" : m.premium > 0.00005 ? "text-yes" : m.premium < -0.00005 ? "text-no" : "text-zinc-200";

  return (
    <div className="card relative overflow-hidden" data-testid="market-ticker">
      <div className="flex items-stretch overflow-x-auto [scrollbar-width:none]">
        <div className="flex shrink-0 items-center gap-2.5 border-r border-line px-4 py-3">
          <span className="relative flex h-2 w-2" aria-hidden>
            {m && <span className="absolute inline-flex h-full w-full rounded-full bg-mint opacity-60 motion-safe:animate-ping" />}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${m ? "bg-mint" : "bg-zinc-600"}`} />
          </span>
          <span className="font-mono text-sm font-semibold tracking-tight text-white">{asset}-PERP</span>
          <span className="label-mono text-zinc-500">Phoenix</span>
        </div>
        <Cell label="Mark" value={m ? fmtPrice(m.mark) : "—"} sub={m?.change24h != null ? <Delta x={m.change24h} suffix=" 24h" /> : undefined} />
        <Cell label="Index" value={m ? fmtPrice(m.index) : "—"} sub="oracle" />
        <Cell
          label="Premium"
          value={m ? <span className={premiumTone}>{fmtSignedPct(m.premium, 3)}</span> : "—"}
          sub={!m ? undefined : m.premium > 0.00005 ? "mark > index · longs pay" : m.premium < -0.00005 ? "mark < index · shorts pay" : "mark ≈ index"}
        />
        <Cell label="Open interest" value={m ? fmtUsdCompact(m.oiUsd) : "—"} sub={m ? `${Math.round(m.oiBase).toLocaleString("en-US")} ${asset}` : undefined} />
        <Cell
          label="Funding (this hour)"
          value={m ? `${(m.fundingApr * 100).toFixed(2)}% APR` : "—"}
          sub={m ? `${(m.fundingHourly * 100).toFixed(5)}% / h` : undefined}
          strong
        />
        <Cell
          label="Next funding in"
          value={<span suppressHydrationWarning>{next === null || now === null ? "--:--" : mmss(next - now)}</span>}
          sub={`settles every ${Math.round(interval / 60)} min`}
          live
        />
        <div className="ml-auto flex shrink-0 items-center gap-3 px-4 py-3">
          <a
            href={phoenixUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line-strong px-3 text-xs font-semibold text-zinc-100 transition-colors hover:border-white/30 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            data-testid="phoenix-outbound"
          >
            Open {asset}-PERP on Phoenix ↗
          </a>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
        <span>Data: Phoenix public API · perp-api.phoenix.trade · refreshes every 20 s</span>
        {!m && <span className="text-zinc-400">connecting…</span>}
      </div>
    </div>
  );
}

function Cell({ label, value, sub, strong, live }: { label: string; value: React.ReactNode; sub?: React.ReactNode; strong?: boolean; live?: boolean }) {
  return (
    <div className="flex shrink-0 flex-col justify-center border-r border-line px-4 py-2.5">
      <div className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">{label}</div>
      <div className={`num mt-0.5 font-mono text-sm font-semibold ${live || strong ? "text-white" : "text-zinc-100"}`}>{value}</div>
      {sub && <div className="num mt-0.5 font-mono text-[10px] text-zinc-500">{sub}</div>}
    </div>
  );
}

function Delta({ x, suffix = "" }: { x: number; suffix?: string }) {
  return (
    <span className={x > 0 ? "text-yes" : x < 0 ? "text-no" : ""}>
      {fmtSignedPct(x)}
      <span className="text-zinc-500">{suffix}</span>
    </span>
  );
}
