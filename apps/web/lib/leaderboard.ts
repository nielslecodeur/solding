// SERVER-ONLY trade ledger for "My bets" (cost basis, past bets) and the leaderboard.
// Every swap / claim on a Solding market touches its pm-AMM market account, so:
//   1. getSignaturesForAddress(market) per market (1 call each, skipped when the market cannot have new activity),
//   2. getParsedTransaction once per new signature (immutable: parsed once, kept in memory for the process),
//   3. per signer: mUSDC delta, YES / NO token deltas (pre/post token balances of the tx).
// Incremental and capped per refresh (public devnet 429s on getTransaction), refreshed at most every 60 s, never
// blocking a page for more than a few seconds: callers get the current (possibly partial) state + a `warm` flag.
import { PublicKey, type ParsedTransactionWithMeta, type TokenBalance } from "@solana/web3.js";
import { KEEPER_AUTHORITY, MUSDC_MINT } from "./constants";
import { data } from "./data";
import { pmClient } from "./pmamm";
import { cached } from "./server/cache";
import { connection } from "./server/chain";
import type { BetMarket, LedgerEntry, LedgerResponse } from "./positions";

/** Devnet SOL sponsor for practice accounts (never trades, excluded anyway). */
export const SPONSOR = "G327LiVJSqWVcPzSJiNH9ra5a7rDUxe13FsfgENx9RK3";
/** Never counted as traders (leaderboard, /stats). */
export const EXCLUDED = new Set([KEEPER_AUTHORITY, SPONSOR]);

const REFRESH_MS = 60_000;
const WARMUP_REFRESH_MS = 5_000;
const MAX_TX_PER_REFRESH = 60;
const CONCURRENCY = 2;

// ---------- markets ----------

/** Solding markets (same list as the UI) with their YES / NO mints (PDA derivation, no RPC). Cached 20 s. */
export function betMarkets(): Promise<BetMarket[]> {
  return cached("bets:markets", 20_000, async () => {
    const client = pmClient(connection());
    const views = await data.listMarkets();
    return views.flatMap((v): BetMarket[] => {
      if (!v.pmAmmAddress) return [];
      const pk = new PublicKey(v.pmAmmAddress);
      const o = v.resolution?.outcome;
      return [
        {
          spec: v.spec,
          windowHours: v.windowHours,
          status: v.status,
          yesPrice: v.yesPrice,
          winner: v.status === "resolved" && (o === "YES" || o === "NO") ? o : null,
          address: v.pmAmmAddress,
          yesMint: client.yesMint(pk).toBase58(),
          noMint: client.noMint(pk).toBase58(),
        },
      ];
    });
  });
}

// ---------- ledger state (per server instance) ----------

interface Scan {
  market: BetMarket;
  /** Unix ms of the last successful signature listing. */
  lastScan: number;
}
const scans = new Map<string, Scan>();
const seen = new Set<string>();
/** signature -> market address, waiting for getParsedTransaction. */
const pending = new Map<string, { market: string; slot: number }>();
/** trader -> market -> entry */
const ledger = new Map<string, Map<string, LedgerEntry>>();
/** Every counted swap / claim, one per transaction (for /stats: volume, trades per day). Append-only. */
const activity: Activity[] = [];
let updatedAt: number | null = null;

function needsListing(s: Scan, now: number): boolean {
  if (!s.lastScan) return true;
  const m = s.market;
  if (m.status === "open") return true;
  // Trading closed at windowStart: one listing after that catches the last trades; then only claims can happen.
  if (m.status === "closed") return s.lastScan < (m.spec.windowStart + 120) * 1000;
  return now - s.lastScan > 5 * 60_000; // resolved: claims, rarely
}

const amountOf = (b: TokenBalance) => Number(b.uiTokenAmount.amount) / 10 ** b.uiTokenAmount.decimals;

function apply(tx: ParsedTransactionWithMeta | null, m: BetMarket) {
  if (!tx?.meta || tx.meta.err) return;
  const logs = tx.meta.logMessages ?? [];
  const swap = logs.some((l) => l.endsWith("Instruction: Swap"));
  const claim = logs.some((l) => l.endsWith("Instruction: ClaimWinnings"));
  if (!swap && !claim) return;
  const signer = tx.transaction.message.accountKeys[0]?.pubkey.toBase58();
  if (!signer || EXCLUDED.has(signer)) return;
  const delta = (mint: string) => {
    const sum = (arr: TokenBalance[] | null | undefined) =>
      (arr ?? []).filter((b) => b.owner === signer && b.mint === mint).reduce((a, b) => a + amountOf(b), 0);
    return sum(tx.meta!.postTokenBalances) - sum(tx.meta!.preTokenBalances);
  };
  const usdc = delta(MUSDC_MINT);
  const yes = delta(m.yesMint);
  const no = delta(m.noMint);
  let byMarket = ledger.get(signer);
  if (!byMarket) ledger.set(signer, (byMarket = new Map()));
  const e = byMarket.get(m.address) ?? { market: m.address, spent: 0, received: 0, yes: 0, no: 0, spentYes: 0, spentNo: 0, trades: 0, lastTs: 0 };
  if (usdc < 0) {
    e.spent += -usdc;
    if (yes > 0) e.spentYes += -usdc;
    else if (no > 0) e.spentNo += -usdc;
  } else e.received += usdc;
  e.yes += yes;
  e.no += no;
  if (swap) e.trades += 1;
  e.lastTs = Math.max(e.lastTs, tx.blockTime ?? 0);
  byMarket.set(m.address, e);
  activity.push({ ts: tx.blockTime ?? 0, trader: signer, market: m.address, usdc, kind: swap ? "swap" : "claim" });
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

async function scanOnce(): Promise<number> {
  const markets = await betMarkets();
  const now = Date.now();
  for (const m of markets) {
    const s = scans.get(m.address);
    if (s) s.market = m;
    else scans.set(m.address, { market: m, lastScan: 0 });
  }
  const c = connection();
  // 1. list new signatures
  const toList = [...scans.values()].filter((s) => needsListing(s, now));
  await pool(toList, CONCURRENCY, async (s) => {
    try {
      const sigs = await c.getSignaturesForAddress(new PublicKey(s.market.address), { limit: 1000 });
      for (const x of sigs) {
        if (x.err || seen.has(x.signature)) continue;
        // resolution / creation txs are the keeper's: skip the fetch when the memo already tells us
        if (x.memo?.includes("solding:")) {
          seen.add(x.signature);
          continue;
        }
        pending.set(x.signature, { market: s.market.address, slot: x.slot });
      }
      s.lastScan = Date.now();
    } catch {
      /* rate-limited: next refresh */
    }
  });
  // Most of a market's history is the keeper's own txs (create, seed, recycle, redeem), which never count. One
  // listing of the keeper's signatures drops them without a getTransaction each: that call is rate-limited hard on
  // devnet RPCs, and parsing them one by one kept a fresh server instance from ever finishing its count.
  if (pending.size > 0) {
    try {
      for (const x of await c.getSignaturesForAddress(new PublicKey(KEEPER_AUTHORITY), { limit: 1000 })) {
        if (pending.delete(x.signature)) seen.add(x.signature);
      }
    } catch {
      /* rate-limited: they get parsed (and skipped) the slow way */
    }
  }
  // 2. parse new transactions, oldest first, capped
  const todo = [...pending.entries()].sort((a, b) => a[1].slot - b[1].slot).slice(0, MAX_TX_PER_REFRESH);
  await pool(todo, CONCURRENCY, async ([sig, { market }]) => {
    try {
      const tx = await c.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      const s = scans.get(market);
      if (s) apply(tx, s.market);
      seen.add(sig);
      pending.delete(sig);
    } catch {
      /* retried next refresh */
    }
  });
  updatedAt = Date.now();
  return updatedAt;
}

const isWarm = () => scans.size > 0 && pending.size === 0 && [...scans.values()].every((s) => s.lastScan > 0);

let inflight: Promise<unknown> = Promise.resolve();

/** Start (or join) a refresh; wait at most `waitMs` for it. Never throws. */
async function refresh(waitMs: number): Promise<void> {
  const ttl = isWarm() ? REFRESH_MS : WARMUP_REFRESH_MS;
  const p = cached("bets:ledger", ttl, scanOnce).catch(() => 0);
  inflight = p;
  await Promise.race([p, new Promise((r) => setTimeout(r, waitMs))]);
}

/** The refresh still running after a response: pass to next/server `after()` so it is not cut short. */
export const ledgerSettled = () => inflight;

// ---------- public API ----------

/** One counted transaction by a trader (keeper and sponsor excluded). */
export interface Activity {
  /** Block time, unix seconds (0 if unknown). */
  ts: number;
  trader: string;
  /** pm-AMM market account. */
  market: string;
  /** Trader's mUSDC change in this tx: < 0 paid (buy), > 0 received (sell or claim). */
  usdc: number;
  kind: "swap" | "claim";
}

/** Every counted swap / claim so far (same scan and refresh as the leaderboard; /stats). */
export async function ledgerActivity(waitMs = 4000): Promise<{ warm: boolean; updatedAt: number | null; markets: number; events: Activity[] }> {
  await refresh(waitMs);
  return { warm: isWarm(), updatedAt, markets: scans.size, events: activity.slice() };
}

/** One trader's ledger entries (for "My bets"). */
export async function ledgerFor(owner: string, waitMs = 2500): Promise<LedgerResponse> {
  await refresh(waitMs);
  return { warm: isWarm(), updatedAt, entries: [...(ledger.get(owner)?.values() ?? [])] };
}

export interface LeaderRow {
  address: string;
  pnl: number;
  /** Markets bet on (with at least one buy). */
  bets: number;
  trades: number;
  /** mUSDC put in. */
  staked: number;
  won: number;
  lost: number;
}

export interface Leaderboard {
  warm: boolean;
  updatedAt: number | null;
  markets: number;
  rows: LeaderRow[];
}

/** Traders ranked by P&L: cash flows + tokens still held at the market price (1 / 0 once resolved). */
export async function leaderboard(waitMs = 4000): Promise<Leaderboard> {
  await refresh(waitMs);
  const prices = new Map([...scans.values()].map((s) => [s.market.address, s.market]));
  const rows: LeaderRow[] = [];
  for (const [address, byMarket] of ledger) {
    const r: LeaderRow = { address, pnl: 0, bets: 0, trades: 0, staked: 0, won: 0, lost: 0 };
    for (const e of byMarket.values()) {
      const m = prices.get(e.market);
      const pYes = !m ? 0 : m.status === "resolved" && m.winner ? (m.winner === "YES" ? 1 : 0) : m.yesPrice;
      const pnl = e.received - e.spent + e.yes * pYes + e.no * (1 - pYes);
      r.pnl += pnl;
      r.trades += e.trades;
      r.staked += e.spent;
      if (e.spent > 0) r.bets += 1;
      if (m?.status === "resolved" && e.spent > 0) {
        if (pnl > 0) r.won += 1;
        else r.lost += 1;
      }
    }
    if (r.trades > 0) rows.push(r);
  }
  rows.sort((a, b) => b.pnl - a.pnl || b.bets - a.bets || a.address.localeCompare(b.address));
  return { warm: isWarm(), updatedAt, markets: scans.size, rows };
}
