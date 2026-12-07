// SERVER-ONLY. "Your Phoenix funding": read one trader's Phoenix perps (MAINNET, public read-only GETs, no key) and
// turn it into a funding bill: open positions, funding paid/received over 24h / 7d, next-24h projection.
//
// Phoenix public API (https://perp-api.phoenix.trade, spec: docs.phoenix.trade/openapi/phoenix-public-api.json).
// Shapes checked against live data on 2026-12-06 (see docs/VENUES.md for the market endpoints):
//   GET /v1/trader/state/{authority}            current positions per subaccount. `margin.positions[SYM].positionValue.ui`
//                                               = signed notional in USD at mark (+ long / - short); `positions[]`
//                                               has `entryPriceUsd`. Unknown wallets answer 200 with
//                                               `capabilities.state: "uninitialized"` and no positions.
//   GET /v1/trader/{authority}/funding-history  hourly funding rows, newest first, all markets:
//                                               {timestamp ISO, symbol "SOL", fundingPayment "-0.70" USD (- = paid,
//                                               + = received), fundingRatePercentage (PERCENT per hour), positionSize
//                                               (signed), positionSide "Long"|"Short"}. Active accounts flip sides
//                                               often, so a 7-day net can mix long and short hours (checked 2026-12-07).
//                                               `startTime` is ignored by the API: we page by cursor (limit 1000).
//                                               404 {"error":"User not found"} for wallets that never traded.
//   GET /v1/markets/stats/latest                {markets:[{symbol, mark_price, current_funding_rate (PERCENT per
//                                               hour), annualized_funding_rate (PERCENT)}]}, one call for all markets.
// Only traderPdaIndex 0 (the default trader account of a wallet) is read.
import { PublicKey } from "@solana/web3.js";
import { cached } from "@/lib/server/cache";
import type { Asset } from "@/lib/types";

const BASE = "https://perp-api.phoenix.trade";
const TIMEOUT_MS = 8_000;
const WALLET_TTL_MS = 60_000;
const STATS_TTL_MS = 30_000;
const HISTORY_PAGE = 1000;
const HISTORY_MAX_PAGES = 5; // 5,000 hourly rows: 7 days of ~30 markets. Beyond that, totals are marked partial.
const DAY = 86_400;
const HOURS_PER_YEAR = 8_760;
/** Phoenix's calm funding level (0.01 % per 8 h). "Runs hot" stress = 2x this, or 2x today's rate if higher. */
export const PHOENIX_NORMAL_APR = 0.1095;
const SOLDING_ASSETS: Asset[] = ["SOL", "BTC", "ETH"];

export type PhoenixErrorCode = "invalid_wallet" | "upstream" | "timeout";

export class PhoenixError extends Error {
  constructor(
    public code: PhoenixErrorCode,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export interface PhoenixPosition {
  /** Phoenix market symbol: "SOL". */
  symbol: string;
  /** Display name: "SOL-PERP". */
  perp: string;
  /** Solding asset when we list funding markets for it, else null. */
  asset: Asset | null;
  side: "long" | "short";
  /** Base units (SOL), positive. */
  size: number;
  /** USD at mark, positive. */
  notionalUsd: number;
  entryPrice: number | null;
  markPrice: number | null;
  /** Phoenix current funding rate, PERCENT per hour (as published). */
  fundingRateHourlyPct: number | null;
  /** Same rate annualized, as a fraction (0.11 = 11 %/yr). Positive = longs pay shorts. */
  fundingApr: number | null;
  /** Net funding on this market, USD: + received, - paid. */
  funding24hUsd: number;
  /** Net over 7 days on this market, whatever the side held at the time. */
  funding7dUsd: number;
  /** Net over 7 days counting only the hours held on the current side. Equals funding7dUsd unless flipped7d. */
  funding7dSameSideUsd: number;
  /** true = this market was also held on the other side in the last 7 days (funding7dUsd mixes both). */
  flipped7d: boolean;
  next24h: {
    /** Net funding over the next 24 h if today's rate holds (+ received, - paid). */
    atCurrentUsd: number;
    /** Stress APR for this side: longs fear funding running hot, shorts fear it flipping negative. */
    stressApr: number;
    /** Net funding over the next 24 h at stressApr. */
    stressUsd: number;
  };
}

export interface PhoenixTrader {
  wallet: string;
  /** Unix seconds. */
  fetchedAt: number;
  /** false = this wallet has no Phoenix trader account. */
  hasAccount: boolean;
  /** Open positions, largest notional first. */
  positions: PhoenixPosition[];
  totals: {
    notionalUsd: number;
    /** Net funding, all markets (closed positions included). + received, - paid. */
    funding24hUsd: number;
    funding7dUsd: number;
    next24hUsd: number;
    next24hStressUsd: number;
  };
  history: {
    /** Unix seconds of the oldest funding row read (null = no rows). */
    oldest: number | null;
    /** false = the 7-day window was cut short by the page cap; 7d figures cover less than 7 days. */
    complete: boolean;
  };
}

// ---------- validation ----------

/** Base58 Solana public key (32 bytes). Returns the canonical base58 string or null. */
export function parseWallet(input: string): string | null {
  const s = input.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return null;
  try {
    return new PublicKey(s).toBase58();
  } catch {
    return null;
  }
}

// ---------- HTTP ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET JSON from Phoenix. 404 -> null. Retries once on 429/5xx/network (honors retry-after, max 3 s). */
async function get<T>(path: string): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(BASE + path, {
        cache: "no-store",
        headers: { accept: "application/json", "user-agent": "solding-web/0.1" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      if (attempt < 2) {
        await sleep(500);
        continue;
      }
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new PhoenixError(timeout ? "timeout" : "upstream", timeout ? "Phoenix took too long to answer." : "Couldn't reach Phoenix.", 504);
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) return null;
    if (res.status === 400) throw new PhoenixError("invalid_wallet", "Phoenix doesn't recognize that address.", 400);
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 3) * 1000 : 800);
      continue;
    }
    throw new PhoenixError("upstream", res.status === 429 ? "Phoenix is rate-limiting us. Try again in a minute." : `Phoenix answered ${res.status}.`, 502);
  }
}

// ---------- raw shapes (only the fields we use) ----------

interface Ui {
  ui: string;
}
interface RawState {
  snapshot?: {
    capabilities?: { state?: string };
    subaccounts?: {
      subaccountIndex: number;
      margin?: { positions?: Record<string, { positionValue?: Ui }> };
      positions?: { symbol: string; entryPriceUsd?: string }[];
    }[];
  };
}
interface RawFundingRow {
  timestamp: string | number;
  symbol: string;
  fundingPayment: string;
  positionSide?: string;
  positionSize?: string;
}
interface RawFundingPage {
  events?: RawFundingRow[];
  nextCursor?: string | null;
  hasMore?: boolean;
}
interface RawStats {
  markets?: { symbol: string; mark_price: number; current_funding_rate: number }[];
}

export interface MarketStat {
  markPrice: number;
  /** PERCENT per hour. */
  fundingRateHourlyPct: number;
}

/** Mark price + current funding of every Phoenix market (shared by all wallets, 30 s). */
export function phoenixMarketStats(): Promise<Map<string, MarketStat>> {
  return cached("phoenix:stats", STATS_TTL_MS, async () => {
    const raw = await get<RawStats>("/v1/markets/stats/latest");
    const m = new Map<string, MarketStat>();
    for (const x of raw?.markets ?? []) {
      if (Number.isFinite(x.mark_price) && Number.isFinite(x.current_funding_rate))
        m.set(x.symbol, { markPrice: x.mark_price, fundingRateHourlyPct: x.current_funding_rate });
    }
    return m;
  });
}

const tsOf = (t: string | number) => (typeof t === "number" ? (t > 1e12 ? t / 1000 : t) : Date.parse(t) / 1000);

/** Funding rows newer than `since` (unix s), newest first, paged by cursor. */
type Side = "long" | "short";
interface FundingRow {
  ts: number;
  symbol: string;
  usd: number;
  /** Side held that hour (null = not given). */
  side: Side | null;
}

function sideOf(e: RawFundingRow): Side | null {
  const s = e.positionSide?.toLowerCase();
  if (s === "long" || s === "short") return s;
  const n = Number(e.positionSize);
  return Number.isFinite(n) && n !== 0 ? (n > 0 ? "long" : "short") : null;
}

async function fundingHistory(wallet: string, since: number): Promise<{ rows: FundingRow[]; complete: boolean }> {
  const rows: FundingRow[] = [];
  let cursor: string | null | undefined;
  for (let page = 0; page < HISTORY_MAX_PAGES; page++) {
    const q = `limit=${HISTORY_PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await get<RawFundingPage>(`/v1/trader/${wallet}/funding-history?${q}`);
    if (!res) return { rows, complete: true }; // 404: never traded
    let reachedEnd = false;
    for (const e of res.events ?? []) {
      const ts = tsOf(e.timestamp);
      const usd = Number(e.fundingPayment);
      if (!Number.isFinite(ts) || !Number.isFinite(usd)) continue;
      if (ts < since) {
        reachedEnd = true;
        break;
      }
      rows.push({ ts, symbol: e.symbol, usd, side: sideOf(e) });
    }
    if (reachedEnd || !res.hasMore || !res.nextCursor) return { rows, complete: true };
    cursor = res.nextCursor;
  }
  return { rows, complete: false };
}

// ---------- math ----------

/** Hourly PERCENT -> annualized fraction (0.00125868 %/h -> 0.11026). */
export const hourlyPctToApr = (pct: number) => (pct / 100) * HOURS_PER_YEAR;

/** Net funding (USD, + received / - paid) over `hours` for a position at a given APR. Positive APR: longs pay. */
export function fundingOver(side: "long" | "short", notionalUsd: number, apr: number, hours = 24): number {
  const dir = side === "long" ? 1 : -1;
  return -dir * notionalUsd * apr * (hours / HOURS_PER_YEAR);
}

/** The bad case for each side. Longs: funding runs hot (2x normal, or 2x today if already above). Shorts: it flips
 *  negative (-normal, or 2x today if already negative). */
export function stressAprFor(side: "long" | "short", currentApr: number): number {
  if (side === "long") return Math.max(2 * PHOENIX_NORMAL_APR, 2 * currentApr);
  return Math.min(-PHOENIX_NORMAL_APR, 2 * currentApr);
}

const r2 = (x: number) => Math.round(x * 100) / 100;

// ---------- main ----------

async function load(wallet: string): Promise<PhoenixTrader> {
  const now = Math.floor(Date.now() / 1000);
  const [state, stats, hist] = await Promise.all([
    get<RawState>(`/v1/trader/state/${wallet}`),
    phoenixMarketStats(),
    fundingHistory(wallet, now - 7 * DAY),
  ]);

  // Funding per symbol (net USD) over 24h / 7d.
  const f24 = new Map<string, number>();
  const f7 = new Map<string, number>();
  const f7Side = new Map<string, number>(); // key `${symbol}:${side}`
  for (const r of hist.rows) {
    f7.set(r.symbol, (f7.get(r.symbol) ?? 0) + r.usd);
    if (r.side) f7Side.set(`${r.symbol}:${r.side}`, (f7Side.get(`${r.symbol}:${r.side}`) ?? 0) + r.usd);
    if (r.ts >= now - DAY) f24.set(r.symbol, (f24.get(r.symbol) ?? 0) + r.usd);
  }

  // Open positions: sum subaccounts per symbol (signed notional), notional-weighted entry.
  const agg = new Map<string, { value: number; entryW: number; entryN: number }>();
  const subs = state?.snapshot?.subaccounts ?? [];
  for (const sa of subs) {
    const entries = new Map((sa.positions ?? []).map((p) => [p.symbol, Number(p.entryPriceUsd)]));
    for (const [sym, p] of Object.entries(sa.margin?.positions ?? {})) {
      const value = Number(p.positionValue?.ui);
      if (!Number.isFinite(value) || Math.abs(value) < 0.01) continue;
      const a = agg.get(sym) ?? { value: 0, entryW: 0, entryN: 0 };
      a.value += value;
      const entry = entries.get(sym);
      if (entry && Number.isFinite(entry)) {
        a.entryW += entry * Math.abs(value);
        a.entryN += Math.abs(value);
      }
      agg.set(sym, a);
    }
  }

  const positions: PhoenixPosition[] = [];
  for (const [symbol, a] of agg) {
    if (Math.abs(a.value) < 0.01) continue;
    const side: Side = a.value > 0 ? "long" : "short";
    const other = f7Side.get(`${symbol}:${side === "long" ? "short" : "long"}`);
    const notionalUsd = Math.abs(a.value);
    const st = stats.get(symbol);
    const apr = st ? hourlyPctToApr(st.fundingRateHourlyPct) : null;
    const stressApr = stressAprFor(side, apr ?? PHOENIX_NORMAL_APR);
    positions.push({
      symbol,
      perp: `${symbol}-PERP`,
      asset: (SOLDING_ASSETS as string[]).includes(symbol) ? (symbol as Asset) : null,
      side,
      size: st && st.markPrice > 0 ? notionalUsd / st.markPrice : 0,
      notionalUsd: r2(notionalUsd),
      entryPrice: a.entryN > 0 ? a.entryW / a.entryN : null,
      markPrice: st?.markPrice ?? null,
      fundingRateHourlyPct: st?.fundingRateHourlyPct ?? null,
      fundingApr: apr,
      funding24hUsd: r2(f24.get(symbol) ?? 0),
      funding7dUsd: r2(f7.get(symbol) ?? 0),
      funding7dSameSideUsd: r2(other === undefined ? (f7.get(symbol) ?? 0) : (f7Side.get(`${symbol}:${side}`) ?? 0)),
      flipped7d: other !== undefined,
      next24h: {
        atCurrentUsd: r2(apr === null ? 0 : fundingOver(side, notionalUsd, apr)),
        stressApr,
        stressUsd: r2(fundingOver(side, notionalUsd, stressApr)),
      },
    });
  }
  positions.sort((a, b) => b.notionalUsd - a.notionalUsd);

  const sum = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));
  const uninitialized = state?.snapshot?.capabilities?.state === "uninitialized";
  return {
    wallet,
    fetchedAt: now,
    hasAccount: !!state && !uninitialized && (subs.length > 0 || hist.rows.length > 0),
    positions,
    totals: {
      notionalUsd: sum(positions.map((p) => p.notionalUsd)),
      funding24hUsd: sum([...f24.values()]),
      funding7dUsd: sum([...f7.values()]),
      next24hUsd: sum(positions.map((p) => p.next24h.atCurrentUsd)),
      next24hStressUsd: sum(positions.map((p) => p.next24h.stressUsd)),
    },
    history: { oldest: hist.rows.length ? hist.rows[hist.rows.length - 1].ts : null, complete: hist.complete },
  };
}

/** Phoenix funding summary for a wallet (base58). Cached 60 s per wallet. Throws PhoenixError. */
export async function phoenixTrader(input: string): Promise<PhoenixTrader> {
  const wallet = parseWallet(input);
  if (!wallet) throw new PhoenixError("invalid_wallet", "That doesn't look like a Solana wallet address.", 400);
  return cached(`phoenix:trader:${wallet}`, WALLET_TTL_MS, () => load(wallet));
}
