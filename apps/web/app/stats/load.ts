// SERVER-ONLY data for /stats. Builds on the caches that already exist, nothing is rescanned:
//   trades, traders, volume : lib/leaderboard.ts ledger (every swap / claim on every Solding market, refreshed <= 60 s)
//   markets, settlements    : data.listMarkets() (keeper markets: 1 cached getProgramAccounts + resolution memos)
//   practice accounts       : the sponsor's own history (getSignaturesForAddress returns the memo text), then one
//                             getParsedTransaction per memo-tagged transfer for its recipient, parsed once per
//                             process (immutable). Refreshed at most every 2 min, never blocks the page > 3 s.
import { PublicKey, type ParsedInstruction, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { EXCLUDED, SPONSOR, ledgerActivity, ledgerSettled } from "@/lib/leaderboard";
import { data } from "@/lib/data";
import { MUSDC_MINT } from "@/lib/constants";
import { unstable_cache } from "next/cache";
import { cached } from "@/lib/server/cache";
import { connection } from "@/lib/server/chain";
import { aggregateStats, SPONSOR_MEMO_MUSDC, SPONSOR_MEMO_SOL, type Stats, type SponsorTransfer } from "@/lib/stats";

const SPONSOR_TTL_MS = 2 * 60_000;
/** Older than this, the shared snapshot is not trusted over this instance's own count. */
const SNAPSHOT_MAX_AGE_MS = 15 * 60_000;
const MAX_PARSE_PER_REFRESH = 80;

const sponsorDone = new Map<string, SponsorTransfer>();
const sponsorPending = new Map<string, { ts: number; memo: string }>();
let sponsorListed = false;
const sponsorComplete = () => sponsorListed && sponsorPending.size === 0;

const isTagged = (memo: string | null | undefined) => !!memo && (memo.includes(SPONSOR_MEMO_SOL) || memo.includes(SPONSOR_MEMO_MUSDC));

/** Wallets paid by the sponsor in one tx: SOL transfer destination, and owners of mUSDC balances (not the sponsor). */
function recipientsOf(tx: ParsedTransactionWithMeta | null): string[] {
  if (!tx?.meta || tx.meta.err) return [];
  const out = new Set<string>();
  for (const ix of tx.transaction.message.instructions) {
    const p = (ix as ParsedInstruction).parsed as { type?: string; info?: { source?: string; destination?: string } } | undefined;
    if ((ix as ParsedInstruction).program === "system" && p?.type === "transfer" && p.info?.source === SPONSOR && p.info.destination) out.add(p.info.destination);
  }
  for (const b of tx.meta.postTokenBalances ?? []) if (b.mint === MUSDC_MINT && b.owner && b.owner !== SPONSOR) out.add(b.owner);
  return [...out];
}

async function scanSponsor(): Promise<boolean> {
  const c = connection();
  const pk = new PublicKey(SPONSOR);
  let before: string | undefined;
  for (let page = 0; page < 5; page++) {
    const sigs = await c.getSignaturesForAddress(pk, { limit: 1000, before });
    let reachedKnown = false;
    for (const s of sigs) {
      if (sponsorDone.has(s.signature)) {
        reachedKnown = true;
        continue;
      }
      if (s.err || !isTagged(s.memo)) continue;
      sponsorPending.set(s.signature, { ts: s.blockTime ?? 0, memo: s.memo ?? "" });
    }
    if (reachedKnown || sigs.length < 1000) break;
    before = sigs[sigs.length - 1].signature;
  }
  sponsorListed = true;
  const todo = [...sponsorPending.entries()].slice(0, MAX_PARSE_PER_REFRESH);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(2, todo.length) }, async () => {
      while (i < todo.length) {
        const [signature, { ts, memo }] = todo[i++];
        try {
          const tx = await c.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
          if (!tx) continue; // not visible yet: next refresh
          sponsorDone.set(signature, { signature, ts, memo, recipients: recipientsOf(tx) });
          sponsorPending.delete(signature);
        } catch {
          /* rate-limited: next refresh */
        }
      }
    }),
  );
  return sponsorComplete();
}

let sponsorInflight: Promise<unknown> = Promise.resolve();

/** Refresh the sponsor scan (at most every 2 min), wait at most `waitMs`. Never throws. */
async function refreshSponsor(waitMs: number): Promise<boolean> {
  const p = cached("stats:sponsor", sponsorComplete() ? SPONSOR_TTL_MS : 5_000, scanSponsor).catch(() => false);
  sponsorInflight = p;
  await Promise.race([p, new Promise((res) => setTimeout(res, waitMs))]);
  return sponsorComplete();
}

export interface StatsPageData {
  stats: Stats;
  /** Every source fully counted (else the page says "still counting"). */
  warm: boolean;
  /** Trade ledger fully counted (traders, trades, volume, days are lower bounds until then). */
  ledgerWarm: boolean;
  /** Sponsor transfers fully counted. */
  sponsorWarm: boolean;
  /** When the trade ledger was last refreshed (ms). */
  updatedAt: number | null;
  /** Markets could not be listed (RPC down): market tiles show "—". */
  marketsError: boolean;
}

/** This server instance's own count (may be partial right after a cold start). */
async function loadLocal(): Promise<StatsPageData> {
  const [ledger, markets, sponsorDoneNow] = await Promise.all([
    ledgerActivity(4000).catch(() => ({ warm: false, updatedAt: null, markets: 0, events: [] })),
    data.listMarkets().catch(() => null),
    refreshSponsor(3000),
  ]);
  const stats = aggregateStats(
    {
      events: ledger.events,
      markets: (markets ?? []).flatMap((m) =>
        m.pmAmmAddress
          ? [{ address: m.pmAmmAddress, status: m.status, outcome: m.resolution?.outcome ?? null, hashMatchesMemo: m.resolution?.hashMatchesMemo ?? null }]
          : [],
      ),
      sponsor: [...sponsorDone.values()],
      excluded: EXCLUDED,
    },
    Date.now() / 1000,
  );
  return {
    stats,
    warm: ledger.warm && sponsorDoneNow && markets !== null,
    ledgerWarm: ledger.warm,
    sponsorWarm: sponsorDoneNow,
    updatedAt: ledger.updatedAt,
    marketsError: markets === null,
  };
}

/**
 * The page's data. The ledger lives in memory per server instance, so a cold instance starts from zero; the last
 * COMPLETE count is also kept in Next's data cache (shared by instances, 60 s, served stale while it refreshes in
 * the background), so a cold instance shows it instead of a partial count. Partial counts are never stored there.
 */
export async function loadStats(): Promise<StatsPageData> {
  let local: Promise<StatsPageData> | null = null;
  const getLocal = () => (local ??= loadLocal());
  const shared = unstable_cache(
    async () => {
      const d = await getLocal();
      if (!d.warm) throw new Error("stats: still counting"); // not cached
      return d;
    },
    ["stats:snapshot:v1"],
    { revalidate: 60 },
  );
  try {
    const snap = await shared();
    // The snapshot only refreshes from a complete count in the background; when it is old, a complete count of
    // this instance wins (a partial one doesn't: old complete numbers beat a "≥" lower bound).
    if (snap.updatedAt !== null && Date.now() - snap.updatedAt > SNAPSHOT_MAX_AGE_MS) {
      const local = await getLocal();
      if (local.warm) return local;
    }
    return snap;
  } catch {
    return getLocal();
  }
}

/** Scans still running after the response: pass to next/server `after()` so they are not cut short. */
export const statsSettled = () => Promise.all([ledgerSettled(), sponsorInflight]);
