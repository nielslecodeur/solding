// SERVER-ONLY. Live Phoenix perp market state (read-only, public mainnet API, no key): mark, index (oracle), premium,
// open interest, current funding, next hourly settlement, 24 h change, plus the last 48 settled hourly prints.
// Client components import only the *types* from here and read the data through /api/phoenix/market/[symbol].
//
// Endpoints (probed 2026-12-06, docs/VENUES.md):
//   GET /v1/markets/stats/latest          {markets:[{symbol, timestamp_ms, mark_price, oracle_price, prev_day_mark_price,
//                                          open_interest (base units), day_volume_usd, current_funding_rate (PERCENT
//                                          per hour), annualized_funding_rate (percent), …}]}  one call for all markets
//   GET /v1/view/exchange/market/{symbol} static config: fundingIntervalSeconds (3600), fundingPeriodSeconds (28800)
//   GET /v1/funding/{symbol}/rates         settled hourly history (via the shared adapter, same parsing as resolution)
import type { Asset } from "../types";
import { ASSETS } from "../constants";
import { fetchJson } from "../server/http";
import { cached } from "../server/cache";
import { phoenix as phoenixAdapter } from "../funding/adapters";
import { HOURS_PER_YEAR } from "../funding/core";

const PHX = "https://perp-api.phoenix.trade";
/** Phoenix web app (www.phoenix.trade/<SYMBOL> is the market page; app.phoenix.trade redirects there). */
export const PHOENIX_APP_URL = "https://www.phoenix.trade";
export const phoenixMarketUrl = (asset: Asset) => `${PHOENIX_APP_URL}/${asset}`;

const STATS_TTL = 15_000;
const HISTORY_TTL = 60_000;
const CONFIG_TTL = 3600_000;
const HISTORY_HOURS = 48;
const H = 3600;

export interface PhoenixTicker {
  asset: Asset;
  /** Phoenix's symbol ("SOL"); displayed as "SOL-PERP". */
  symbol: string;
  /** Snapshot time, Unix seconds. */
  ts: number;
  mark: number;
  /** Oracle (index) price. */
  index: number;
  /** (mark − index) / index, fraction. Mark above index → longs pay shorts. */
  premium: number;
  /** Mark vs mark 24 h ago, fraction (null if unknown). */
  change24h: number | null;
  /** Open interest in base units (SOL) and in USD at the mark. */
  oiBase: number;
  oiUsd: number;
  volume24hUsd: number;
  /** Funding accruing this hour, as an hourly fraction (Phoenix publishes it in percent). */
  fundingHourly: number;
  /** Same, annualized (× 8,760), fraction: 0.1102 = 11.02 % APR. */
  fundingApr: number;
  fundingIntervalSec: number;
  /** Next hourly settlement, Unix seconds. */
  nextFundingTs: number;
}

export interface PhoenixMarketSnapshot extends PhoenixTicker {
  /** Last 48 settled hourly prints (ts = snapped settlement hour, apr fraction), ascending. */
  settled: { ts: number; apr: number }[];
}

interface RawStats {
  symbol: string;
  timestamp_ms: string | number;
  mark_price: number;
  oracle_price: number;
  prev_day_mark_price?: number | null;
  open_interest: number;
  day_volume_usd: number;
  current_funding_rate: number;
}
interface RawConfig {
  fundingIntervalSeconds?: number;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v));

function allStats(): Promise<Map<string, RawStats>> {
  return cached("phx:stats:all", STATS_TTL, async () => {
    const j = await fetchJson<{ markets: RawStats[] }>(`${PHX}/v1/markets/stats/latest`);
    return new Map(j.markets.map((m) => [m.symbol, m]));
  });
}

function intervalSec(asset: Asset): Promise<number> {
  return cached(`phx:config:${asset}`, CONFIG_TTL, async () => {
    const j = await fetchJson<RawConfig>(`${PHX}/v1/view/exchange/market/${asset}`);
    const s = num(j.fundingIntervalSeconds);
    return Number.isFinite(s) && s > 0 ? s : H;
  }).catch(() => H);
}

function toTicker(asset: Asset, r: RawStats, interval: number, nowSec: number): PhoenixTicker {
  const mark = num(r.mark_price);
  const index = num(r.oracle_price);
  const prev = num(r.prev_day_mark_price);
  const oiBase = num(r.open_interest);
  const fundingHourly = num(r.current_funding_rate) / 100; // PERCENT per hour → fraction
  return {
    asset,
    symbol: r.symbol,
    ts: Math.floor(num(r.timestamp_ms) / 1000),
    mark,
    index,
    premium: index > 0 ? (mark - index) / index : 0,
    change24h: prev > 0 ? (mark - prev) / prev : null,
    oiBase,
    oiUsd: oiBase * mark,
    volume24hUsd: num(r.day_volume_usd),
    fundingHourly,
    fundingApr: fundingHourly * (H / interval) * HOURS_PER_YEAR,
    fundingIntervalSec: interval,
    nextFundingTs: Math.floor(nowSec / interval) * interval + interval,
  };
}

export function isPhoenixAsset(s: string): s is Asset {
  return (ASSETS as string[]).includes(s);
}

/** Live ticker for one market (one cached upstream call shared by every market). */
export async function getPhoenixTicker(asset: Asset): Promise<PhoenixTicker> {
  const [stats, interval] = await Promise.all([allStats(), intervalSec(asset)]);
  const r = stats.get(asset);
  if (!r) throw new Error(`phoenix: no stats for ${asset}`);
  return toTicker(asset, r, interval, Math.floor(Date.now() / 1000));
}

/** SOL / BTC / ETH tickers (missing ones are skipped). */
export async function getPhoenixTickers(assets: Asset[] = ASSETS): Promise<PhoenixTicker[]> {
  const rows = await Promise.allSettled(assets.map(getPhoenixTicker));
  return rows.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

function recentSettled(asset: Asset): Promise<{ ts: number; apr: number }[]> {
  return cached(`phx:settled:${asset}`, HISTORY_TTL, async () => {
    const now = Math.floor(Date.now() / 1000);
    const from = Math.floor(now / H) * H - HISTORY_HOURS * H;
    const samples = await phoenixAdapter.fetchSettled(asset, from, now);
    const byTs = new Map<number, number>();
    for (const s of samples) byTs.set(s.ts, s.apr);
    return [...byTs].sort((a, b) => a[0] - b[0]).map(([ts, apr]) => ({ ts, apr }));
  });
}

/** Ticker + recent settled history for the market page. History failure degrades to an empty list. */
export async function getPhoenixMarket(asset: Asset): Promise<PhoenixMarketSnapshot> {
  const [t, settled] = await Promise.all([getPhoenixTicker(asset), recentSettled(asset).catch(() => [])]);
  return { ...t, settled };
}

/** Same, but gives up after `ms` (null) so a slow venue never holds a page render; the client polls anyway. */
export function getPhoenixMarketFast(asset: Asset, ms = 2500): Promise<PhoenixMarketSnapshot | null> {
  return Promise.race([getPhoenixMarket(asset).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}
