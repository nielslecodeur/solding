// Chain access for the keeper: the pm-AMM wrapper from packages/pmamm plus the few extra calls the keeper needs
// (resolve + memo in one tx, LP residuals, redeem_pair). @solana/web3.js is loaded from packages/pmamm's
// node_modules so there is exactly one copy of it (same PublicKey / TransactionInstruction classes as the SDK).

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
// Types only (erased at run time); a tsconfig "paths" alias would also be applied by tsx at run time, so no alias.
import type * as Web3 from "../../pmamm/node_modules/@solana/web3.js/lib/index.d.ts";
import { DEVNET, SoldingPmAmm, fromRaw, loadKeypair, toRaw, type MarketView, type Side } from "../../pmamm/src/client.ts";
import { KEEPER_KEY, RPC_URL_FILE } from "./config.ts";
import { log } from "./util.ts";

const req = createRequire(new URL("../../pmamm/package.json", import.meta.url));
export const web3 = req("@solana/web3.js") as typeof Web3;

export const MEMO_PROGRAM_ID = new web3.PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export function rpcUrl(): string {
  if (process.env.RPC_URL) return process.env.RPC_URL;
  if (existsSync(RPC_URL_FILE)) {
    const u = readFileSync(RPC_URL_FILE, "utf8").trim();
    if (u) return u;
  }
  return DEVNET.rpc;
}

/** Hide any api key in an RPC URL before logging it. */
export const redactUrl = (u: string) => u.replace(/([?&](api[-_]?key|key|token)=)[^&]+/gi, "$1***").replace(/\/\/([^/]*@)/, "//***@");

export interface Keeper {
  pm: SoldingPmAmm;
  kp: Web3.Keypair;
  pubkey: Web3.PublicKey;
}

export function keeper(): Keeper {
  const kp = loadKeypair(KEEPER_KEY);
  const pm = SoldingPmAmm.devnet(kp, rpcUrl());
  if (!pm.sdk.programId.equals(DEVNET.programId)) throw new Error("not the devnet program");
  return { pm, kp, pubkey: kp.publicKey };
}

const RETRYABLE = /429|Too Many Requests|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|timed? ?out|50[234]|Blockhash not found|block height exceeded|Node is behind/i;

/**
 * Retry an operation on RPC throttling / transient network errors, with exponential backoff.
 * Operations passed here must be check-then-act (safe to rerun after a send that may have landed).
 */
export async function withRetry<T>(label: string, fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = errMsg(e);
      if (i >= tries || !RETRYABLE.test(msg)) throw e;
      const wait = Math.min(30_000, 2000 * 2 ** (i - 1));
      log(`  ${label}: transient error (${msg.slice(0, 120)}), retry ${i}/${tries - 1} in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) {
    const logs = (e as { logs?: string[] }).logs;
    const anchorish = logs?.find((l) => /Error Code|Error Message|custom program error/.test(l));
    return anchorish ? `${e.message} | ${anchorish}` : e.message;
  }
  return String(e);
}

/** resolve_market(side) + a Memo instruction in ONE transaction: the memo is the on-chain commitment. */
export async function resolveWithMemo(k: Keeper, market: Web3.PublicKey, side: Side, memo: string): Promise<string> {
  if (Buffer.byteLength(memo) > 500) throw new Error("memo too long");
  const ix = await k.pm.sdk.ix.resolveMarket({ signer: k.pubkey, market, side: side === "YES" ? "yes" : "no" });
  const memoIx = new web3.TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: k.pubkey, isSigner: true, isWritable: false }],
    data: Buffer.from(memo, "utf8"),
  });
  const cu = web3.ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 });
  return k.pm.sdk.sendIxs([cu, ix, memoIx]);
}

/** claim_lp_residuals; returns null when there is nothing to claim (simulation rejects, no fee paid). */
export async function claimResiduals(k: Keeper, market: Web3.PublicKey): Promise<string | null> {
  try {
    return await k.pm.sdk.send.claimLpResiduals(market);
  } catch (e) {
    if (/NoResidualsToClaim|No residuals/i.test(errMsg(e))) return null;
    throw e;
  }
}

/** Burn min(YES, NO) pairs held by the keeper for mUSDC (works before resolution). */
export async function redeemPairs(k: Keeper, market: Web3.PublicKey): Promise<{ sig: string; amount: number } | null> {
  const { yes, no } = await k.pm.positions(market, k.pubkey);
  const raw = Math.min(toRaw(yes), toRaw(no));
  if (raw <= 0) return null;
  const sig = await k.pm.sdk.send.redeemPair(market, raw);
  return { sig, amount: fromRaw(raw) };
}

export async function claimWinnings(k: Keeper, market: Web3.PublicKey): Promise<string | null> {
  const { yes, no } = await k.pm.positions(market, k.pubkey);
  if (!(yes > 0 || no > 0)) return null;
  return k.pm.sdk.send.claimWinnings(market);
}

export async function listKeeperMarkets(k: Keeper): Promise<Map<string, MarketView>> {
  const views = await withRetry("listMarkets", () => k.pm.listMarkets(k.pubkey));
  return new Map(views.map((v) => [v.address, v]));
}

export type { MarketView, Side };
