// SERVER-ONLY chain reads: keeper markets, resolution memos, volume. Few RPC calls, all cached.
import { createHash } from "node:crypto";
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { MarketAccount } from "@pm-amm/sdk";
import { KEEPER_AUTHORITY, MARKET_ACCOUNT_SIZE, MEMO_PREFIX, MUSDC_MINT } from "../constants";
import { makeConnection, serverRpcUrl } from "../rpc";
import { pmClient, toChainMarket, type ChainMarket } from "../pmamm";
import { cached, swr } from "./cache";

let conn: ReturnType<typeof makeConnection> | null = null;
export function connection() {
  if (!conn) conn = makeConnection(serverRpcUrl());
  return conn;
}
export const keeperPk = () => new PublicKey(KEEPER_AUTHORITY);

/** Same as packages/pmamm marketIdFor: first 6 bytes (u48 BE) of sha256("solding:" + specId). */
export function marketIdFor(specId: string): number {
  return createHash("sha256").update(`solding:${specId}`).digest().readUIntBE(0, 6);
}
export function marketAddressFor(specId: string): string {
  return pmClient(connection()).marketPda(marketIdFor(specId)).toBase58();
}

/** All current-layout pm-AMM markets whose authority is the keeper: ONE getProgramAccounts, cached 20 s. */
export function keeperMarkets(): Promise<ChainMarket[]> {
  return cached("chain:markets", 20_000, async () => {
    const client = pmClient(connection());
    const ns = client.program.account as unknown as {
      market: { all(f: object[]): Promise<{ publicKey: PublicKey; account: MarketAccount }[]> };
    };
    const all = await ns.market.all([{ dataSize: MARKET_ACCOUNT_SIZE }, { memcmp: { offset: 8, bytes: KEEPER_AUTHORITY } }]);
    const now = Math.floor(Date.now() / 1000);
    return all.map((a) => toChainMarket(a.publicKey, a.account, now));
  });
}

// ---------- resolution memos ----------

export interface ResolutionMemo {
  specId: string;
  outcome: "YES" | "NO";
  twapApr: number;
  samplesSha256: string;
  signature: string;
  blockTime: number | null;
  raw: string;
}

const MEMO_RE = /solding:v1:([A-Za-z0-9.-]+):(YES|NO):(-?[0-9.]+):([0-9a-f]{64})/; // MEMO_PREFIX + fields

export function parseMemo(memo: string): Omit<ResolutionMemo, "signature" | "blockTime"> | null {
  const m = MEMO_RE.exec(memo);
  if (!m) return null;
  return { specId: m[1], outcome: m[2] as "YES" | "NO", twapApr: Number(m[3]), samplesSha256: m[4], raw: m[0] };
}

/**
 * Resolution txs carry `solding:v1:<specId>:<YES|NO>:<twapApr>:<sha256>` in a memo, signed by the keeper.
 * getSignaturesForAddress returns the memo text directly, so this is 1-2 RPC calls for the whole history.
 */
export function keeperMemos(): Promise<Map<string, ResolutionMemo>> {
  return cached("chain:memos", 45_000, async () => {
    const c = connection();
    const out = new Map<string, ResolutionMemo>();
    let before: string | undefined;
    for (let page = 0; page < 3; page++) {
      const sigs = await c.getSignaturesForAddress(keeperPk(), { limit: 1000, before });
      for (const s of sigs) {
        if (s.err || !s.memo || !s.memo.includes(MEMO_PREFIX)) continue;
        const p = parseMemo(s.memo);
        if (p && !out.has(p.specId)) out.set(p.specId, { ...p, signature: s.signature, blockTime: s.blockTime ?? null });
      }
      if (sigs.length < 1000) break;
      before = sigs[sigs.length - 1].signature;
    }
    return out;
  });
}

// ---------- volume (incremental scan of the keeper's mUSDC account) ----------
// Every swap pays 1 % to the market creator's mUSDC ATA, so the signatures of that ONE account list every trade
// on every keeper market. We fetch only new transactions (incremental, capped per refresh).

interface MarketFlow {
  volumeUsdc: number;
  trades: number;
  traders: Set<string>;
}
const flows = new Map<string, MarketFlow>();
const seen = new Set<string>();
const MAX_NEW_PER_REFRESH = 60;
const CONCURRENCY = 3; // public devnet rate-limits getTransaction per method; batches get 429 per item

function applyTx(tx: ParsedTransactionWithMeta | null) {
  if (!tx?.meta || tx.meta.err) return;
  const logs = tx.meta.logMessages ?? [];
  if (!logs.some((l) => l.includes("Instruction: Swap"))) return;
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const signer = keys[0];
  const market = keys.find((k) => flows.has(k));
  if (!market) return;
  const bal = (arr: typeof tx.meta.preTokenBalances) =>
    (arr ?? []).filter((b) => b.mint === MUSDC_MINT && b.owner === signer).reduce((a, b) => a + Number(b.uiTokenAmount.uiAmount ?? 0), 0);
  const delta = bal(tx.meta.postTokenBalances) - bal(tx.meta.preTokenBalances);
  const f = flows.get(market)!;
  f.volumeUsdc += Math.abs(delta);
  f.trades += 1;
  f.traders.add(signer);
}

type Flows = Map<string, { volumeUsdc: number; trades: number; traders: number }>;

/** Non-blocking: pages never wait more than 1.5 s for the volume scan (it keeps running in the background). */
export function marketFlows(marketAddresses: string[]): Promise<Flows> {
  return swr("chain:flows", 60_000, () => scanFlows(marketAddresses), 1500, new Map());
}

async function scanFlows(marketAddresses: string[]): Promise<Flows> {
  {
    for (const a of marketAddresses) if (!flows.has(a)) flows.set(a, { volumeUsdc: 0, trades: 0, traders: new Set() });
    const c = connection();
    const ata = getAssociatedTokenAddressSync(new PublicKey(MUSDC_MINT), keeperPk());
    const sigs = (await c.getSignaturesForAddress(ata, { limit: 1000 })).filter((s) => !s.err && !seen.has(s.signature));
    // Oldest first, capped: the rest is picked up at the next refresh. A failed fetch is retried next time.
    const todo = sigs.reverse().slice(0, MAX_NEW_PER_REFRESH);
    let i = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (i < todo.length) {
          const s = todo[i++];
          try {
            applyTx(await c.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
            seen.add(s.signature);
          } catch {
            /* rate-limited: next refresh */
          }
        }
      }),
    );
    const out: Flows = new Map();
    for (const [k, f] of flows) out.set(k, { volumeUsdc: Math.round(f.volumeUsdc * 100) / 100, trades: f.trades, traders: f.traders.size });
    return out;
  }
}
