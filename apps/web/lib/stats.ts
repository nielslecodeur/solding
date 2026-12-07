// Pure aggregation behind /stats (no I/O, unit-tested in test/stats.test.ts). The inputs come from caches that
// already exist: the trade ledger (lib/leaderboard.ts: every swap / claim on every Solding market), the market list
// (lib/data.ts: keeper markets + resolutions) and the sponsor's memo transfers (app/stats/load.ts).

/** Solding went live on devnet on Dec 5, 2026 (first keeper market): the daily chart starts here. UTC midnight. */
export const LAUNCH_TS = Date.UTC(2026, 11, 5) / 1000;
const DAY = 86_400;

export const SPONSOR_MEMO_SOL = "solding:sponsor:v1";
export const SPONSOR_MEMO_MUSDC = "solding:sponsor:musdc:v1";

export interface StatsEvent {
  ts: number;
  trader: string;
  market: string;
  /** Trader's mUSDC change: < 0 paid, > 0 received. */
  usdc: number;
  kind: "swap" | "claim";
}

export interface StatsMarket {
  address: string;
  status: "open" | "closed" | "resolved";
  outcome: "YES" | "NO" | "INVALID" | null;
  /** Recomputed sha256 === the one in the settlement memo (null = not checkable). */
  hashMatchesMemo: boolean | null;
}

export interface SponsorTransfer {
  signature: string;
  ts: number;
  memo: string;
  /** Wallets that received devnet SOL and/or play money in this transaction. */
  recipients: string[];
}

export interface DayStat {
  /** UTC midnight, unix seconds. */
  day: number;
  trades: number;
  traders: number;
  volumeUsdc: number;
}

export interface Stats {
  traders: number;
  trades: number;
  /** mUSDC paid on buys + received on sells (swaps only; claims are payouts, not trading). */
  volumeUsdc: number;
  claims: number;
  markets: {
    created: number;
    /** Markets with at least one trade. */
    traded: number;
    settled: number;
    settledYes: number;
    settledNo: number;
    /** Settled markets whose recomputed fingerprint matches the memo on Solana. */
    proofsMatching: number;
    open: number;
    /** Trading closed, window running or waiting for the keeper. */
    awaiting: number;
  };
  /** Unique wallets funded by the sponsor (memo-tagged transfers only). */
  practice: { accounts: number; transfers: number; solTransfers: number; musdcTransfers: number };
  daily: DayStat[];
  firstTradeTs: number | null;
  lastTradeTs: number | null;
}

const dayOf = (ts: number) => Math.floor(ts / DAY) * DAY;
const round2 = (x: number) => Math.round(x * 100) / 100;

/** `now` in unix seconds. `excluded` wallets (keeper, sponsor) are never counted as traders, whatever the input. */
export function aggregateStats(
  input: { events: StatsEvent[]; markets: StatsMarket[]; sponsor: SponsorTransfer[]; excluded: Iterable<string> },
  now: number,
): Stats {
  const excluded = new Set(input.excluded);
  const swaps = input.events.filter((e) => e.kind === "swap" && !excluded.has(e.trader));
  const claims = input.events.filter((e) => e.kind === "claim" && !excluded.has(e.trader));

  const days = new Map<number, { trades: number; traders: Set<string>; volume: number }>();
  const start = dayOf(Math.min(LAUNCH_TS, ...swaps.filter((e) => e.ts > 0).map((e) => e.ts)));
  for (let d = start; d <= dayOf(now); d += DAY) days.set(d, { trades: 0, traders: new Set(), volume: 0 });
  for (const e of swaps) {
    if (e.ts <= 0) continue;
    const d = days.get(dayOf(e.ts));
    if (!d) continue; // in the future vs `now`: clock skew, ignored in the chart only
    d.trades += 1;
    d.traders.add(e.trader);
    d.volume += Math.abs(e.usdc);
  }
  const times = swaps.map((e) => e.ts).filter((t) => t > 0);

  const ms = input.markets;
  const known = new Set(ms.map((m) => m.address));
  const settled = ms.filter((m) => m.status === "resolved");
  const memoOf = (t: SponsorTransfer) => ({ sol: t.memo.includes(SPONSOR_MEMO_SOL), musdc: t.memo.includes(SPONSOR_MEMO_MUSDC) });
  const tagged = input.sponsor.filter((t) => memoOf(t).sol || memoOf(t).musdc);
  const funded = new Set(tagged.flatMap((t) => t.recipients).filter((w) => !excluded.has(w)));

  return {
    traders: new Set(swaps.map((e) => e.trader)).size,
    trades: swaps.length,
    volumeUsdc: round2(swaps.reduce((a, e) => a + Math.abs(e.usdc), 0)),
    claims: claims.length,
    markets: {
      created: ms.length,
      traded: new Set(swaps.map((e) => e.market).filter((a) => known.has(a))).size,
      settled: settled.length,
      settledYes: settled.filter((m) => m.outcome === "YES").length,
      settledNo: settled.filter((m) => m.outcome !== "YES").length, // pm-AMM has no INVALID: low coverage settles NO
      proofsMatching: settled.filter((m) => m.hashMatchesMemo === true).length,
      open: ms.filter((m) => m.status === "open").length,
      awaiting: ms.filter((m) => m.status === "closed").length,
    },
    practice: {
      accounts: funded.size,
      transfers: tagged.length,
      solTransfers: tagged.filter((t) => memoOf(t).sol).length,
      musdcTransfers: tagged.filter((t) => memoOf(t).musdc).length,
    },
    daily: [...days.entries()].map(([day, d]) => ({ day, trades: d.trades, traders: d.traders.size, volumeUsdc: round2(d.volume) })),
    firstTradeTs: times.length ? Math.min(...times) : null,
    lastTradeTs: times.length ? Math.max(...times) : null,
  };
}
