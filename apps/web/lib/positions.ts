// "My bets" and leaderboard helpers shared by server and browser (pure, no RPC, no node imports).
// Holdings come from ONE getParsedTokenAccountsByOwner (already polled by the trader context, see
// components/Providers.tsx); cost basis and past bets come from the server ledger (lib/leaderboard.ts, /api/ledger).
import type { Asset, FundingMarketSpec } from "./types";

export type Side = "YES" | "NO";

/** Compact, serializable market for "My bets" (server page -> client component). */
export interface BetMarket {
  spec: FundingMarketSpec;
  windowHours: number;
  status: "open" | "closed" | "resolved";
  yesPrice: number;
  winner: Side | null;
  /** pm-AMM market account (devnet). */
  address: string;
  yesMint: string;
  noMint: string;
}

/** One trader's flows on one market, from the ledger (sum over their swaps and claims). */
export interface LedgerEntry {
  market: string;
  /** mUSDC paid on buys (positive). */
  spent: number;
  /** mUSDC received from sells and collected winnings (positive). */
  received: number;
  /** Net YES / NO tokens acquired through the scanned txs (should equal the on-chain balance). */
  yes: number;
  no: number;
  /** mUSDC spent per side, to tell which side a bet was on. */
  spentYes: number;
  spentNo: number;
  trades: number;
  lastTs: number;
}

export interface LedgerResponse {
  /** false until the first full scan of every market finished ("warming up"). */
  warm: boolean;
  updatedAt: number | null;
  entries: LedgerEntry[];
}

// ---------- plain words (docs/UX_COPY.md; questions and times come from lib/format.ts) ----------

const BASELINE = 0.1095; // the Phoenix baseline (docs/UX_COPY.md), same as lib/format.ts BASELINE_APR
const isBaselineStrike = (k: number) => Math.abs(k - BASELINE) < 1e-6;
const kPct = (k: number) => `${+(k * 100).toFixed(2)}%`;

/**
 * What a side means, in words (share text, OG card, "My bets"):
 *   10.95 %: YES "funding runs hot (above the Phoenix baseline)", NO "funding stays at or below the Phoenix baseline"
 *   other  : YES "funding averages above 10% APR",                NO "funding averages 10% APR or less"
 */
export function sideMeans(side: Side, strikeApr: number): string {
  if (isBaselineStrike(strikeApr))
    return side === "YES" ? "funding runs hot (above the Phoenix baseline)" : "funding stays at or below the Phoenix baseline";
  return side === "YES" ? `funding averages above ${kPct(strikeApr)} APR` : `funding averages ${kPct(strikeApr)} APR or less`;
}

// ---------- positions ----------

export type BetStatus = "live" | "waiting" | "won" | "lost";

export interface BetRow {
  market: BetMarket;
  /** Tokens held now (on-chain). */
  yes: number;
  no: number;
  /** Main side of the bet (largest stake, else largest holding). */
  side: Side;
  /** mUSDC put in (buys). null = ledger not ready. */
  paid: number | null;
  /** mUSDC already taken out (sells + collected winnings). */
  received: number;
  /** Value of the tokens held now at market price (1 / 0 once resolved). */
  value: number;
  /** received + value - paid. null = unknown (ledger warming up or not yet synced with the latest trade). */
  pnl: number | null;
  status: BetStatus;
  statusText: string;
  /** Winning tokens still to collect (resolved markets). */
  toCollect: number;
  /** Holds nothing any more (sold or collected): history row. */
  closed: boolean;
}

const EPS = 1e-6;

function priceOf(m: BetMarket, side: Side): number {
  if (m.status === "resolved" && m.winner) return m.winner === side ? 1 : 0;
  return side === "YES" ? m.yesPrice : 1 - m.yesPrice;
}

export function statusFor(m: BetMarket, side: Side): { status: BetStatus; text: string } {
  if (m.status === "resolved" && m.winner) return m.winner === side ? { status: "won", text: "won" } : { status: "lost", text: "lost" };
  const lead: Side = m.yesPrice >= 0.5 ? "YES" : "NO";
  if (m.status === "open") return { status: "live", text: `live — ${lead} winning so far` };
  return { status: "waiting", text: `result soon — ${lead} was ahead when trading closed` };
}

/**
 * Build "My bets" rows: every market where the owner holds YES/NO tokens (on-chain balances by mint), plus past
 * bets found in the ledger (sold or collected). P&L uses the ledger cost basis only when it agrees with the
 * on-chain balance (else a trade is not scanned yet: pnl = null, "updating").
 */
export function buildBets(markets: BetMarket[], tokens: Record<string, number>, ledger: LedgerResponse | null): BetRow[] {
  const byMarket = new Map((ledger?.entries ?? []).map((e) => [e.market, e]));
  const rows: BetRow[] = [];
  for (const m of markets) {
    const yes = tokens[m.yesMint] ?? 0;
    const no = tokens[m.noMint] ?? 0;
    const e = byMarket.get(m.address);
    const holds = yes > EPS || no > EPS;
    if (!holds && !e) continue;
    const value = yes * priceOf(m, "YES") + no * priceOf(m, "NO");
    const side: Side = e && e.spentYes + e.spentNo > EPS ? (e.spentYes >= e.spentNo ? "YES" : "NO") : yes >= no ? "YES" : "NO";
    const synced = !!e && Math.abs(e.yes - yes) < 1e-3 && Math.abs(e.no - no) < 1e-3;
    const paid = e && synced ? e.spent : null;
    const st = statusFor(m, side);
    const toCollect = m.status === "resolved" && m.winner ? (m.winner === "YES" ? yes : no) : 0;
    rows.push({
      market: m,
      yes,
      no,
      side,
      paid,
      received: e?.received ?? 0,
      value,
      pnl: paid === null ? null : (e?.received ?? 0) + value - paid,
      status: st.status,
      statusText: st.text,
      toCollect,
      closed: !holds,
    });
  }
  const rank: Record<BetStatus, number> = { won: 0, live: 1, waiting: 2, lost: 3 };
  return rows.sort(
    (a, b) =>
      Number(a.closed) - Number(b.closed) ||
      Number(b.toCollect > EPS) - Number(a.toCollect > EPS) ||
      rank[a.status] - rank[b.status] ||
      b.market.spec.windowStart - a.market.spec.windowStart,
  );
}

// ---------- nicknames ----------

const ADJ = [
  "Calm", "Hot", "Lucky", "Bold", "Sly", "Swift", "Cool", "Wild", "Zen", "Brave", "Sharp", "Witty", "Sunny", "Steady", "Quiet", "Fierce",
  "Clever", "Jolly", "Nimble", "Cosmic", "Mellow", "Rapid", "Shiny", "Spicy", "Frosty", "Golden", "Hasty", "Plucky", "Salty", "Breezy", "Cheeky", "Daring",
];
const ANIMAL = [
  "Otter", "Falcon", "Walrus", "Fox", "Panda", "Lynx", "Gecko", "Heron", "Bison", "Koala", "Orca", "Raven", "Moose", "Tiger", "Llama", "Badger",
  "Dolphin", "Owl", "Yak", "Crab", "Mantis", "Puffin", "Hedgehog", "Jaguar", "Squid", "Wombat", "Beaver", "Shark", "Lemur", "Ibex", "Marmot", "Narwhal",
];

/** Deterministic fun nickname from an address ("Spicy Walrus"), FNV-1a over the base58 string. */
export function nickname(address: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < address.length; i++) {
    h ^= address.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${ADJ[h % ADJ.length]} ${ANIMAL[(h >>> 8) % ANIMAL.length]}`;
}

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// ---------- sharing ----------

/** Path of the share page (its OG image is the "I called it" card). */
export function sharePath(p: { specId: string; side: Side; paid: number; got: number }): string {
  const q = new URLSearchParams({ m: p.specId, side: p.side, paid: p.paid.toFixed(2), got: p.got.toFixed(2) });
  return `/share?${q}`;
}

export function shareText(p: { asset: Asset; strikeApr: number; side: Side; paid: number; got: number }): string {
  return `I called it: paid $${p.paid.toFixed(0)} for ${p.side} (${p.asset} ${sideMeans(p.side, p.strikeApr)}) and collected $${p.got.toFixed(0)} on Solding. Your turn (play money on Solana devnet):`;
}

export function xIntentUrl(text: string, url: string): string {
  return `https://x.com/intent/tweet?${new URLSearchParams({ text, url })}`;
}
