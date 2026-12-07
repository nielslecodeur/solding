// "Practice account" (UI name; technically a burner wallet): a throwaway DEVNET keypair kept in this browser's localStorage, so a judge can trade
// in one click without installing a wallet. Funding:
//   - mUSDC: Spark's pm-AMM faucet, called FROM THE BROWSER (it allows CORS), so each visitor uses their own
//     IP quota (1,000 mUSDC per wallet per hour, 5 claims per IP per day, 500 claims per day in total).
//     When it refuses (its global daily cap is often hit), our /api/sponsor route sends a smaller fallback amount
//     of mUSDC (SPONSOR_MUSDC_FALLBACK, default 100) from Solding's sponsor wallet.
//   - SOL:   Spark's faucet SOL drip is empty, so /api/sponsor sends 0.01 SOL once per wallet, in the same
//     transaction as the mUSDC fallback when both are needed.
import { Keypair, type PublicKey } from "@solana/web3.js";
import { SPARK_FAUCET_URL } from "./constants";

export interface Burner {
  publicKey: string;
  secretKey: number[]; // devnet throwaway only, never use for real funds
}

const KEY = "solding.burner.v2";

export function loadBurner(): Burner | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    const b = raw ? (JSON.parse(raw) as Burner) : null;
    return b && Array.isArray(b.secretKey) && b.secretKey.length === 64 ? b : null;
  } catch {
    return null;
  }
}

export function saveBurner(b: Burner | null) {
  if (b) localStorage.setItem(KEY, JSON.stringify(b));
  else localStorage.removeItem(KEY);
}

export function burnerKeypair(b: Burner): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(b.secretKey));
}

export function newBurner(): Burner {
  const kp = Keypair.generate();
  const b: Burner = { publicKey: kp.publicKey.toBase58(), secretKey: Array.from(kp.secretKey) };
  saveBurner(b);
  return b;
}

export type FundResult =
  | { ok: true; signature: string; amount: number }
  | {
      ok: false;
      /** Technical message (shown only in a collapsed "Details" block). */
      error: string;
      /** HTTP status, 0 = network error / unreachable. */
      status?: number;
      /** Seconds to wait before retrying, when the service says so. */
      retryAfterSec?: number;
    };

/**
 * Seconds from a human wait in an error text: Spark's faucet says "… — try again in 6 h" / "in 37 min".
 * Its Retry-After header is not readable cross-origin (not CORS-exposed), so the text is the only source.
 */
export function parseRetryText(text: string): number | undefined {
  const m = /(?:try again |retry )?in (?:about |~)?(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\b/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!(n > 0)) return undefined;
  const unit = m[2].toLowerCase();
  return Math.round(unit.startsWith("h") ? n * 3600 : unit.startsWith("m") ? n * 60 : n);
}

/** Retry-After from the header (same-origin only), a JSON field, or the error text. */
export function retryAfter(headers: { get(name: string): string | null }, body: Record<string, unknown>): number | undefined {
  const h = Number(headers.get("retry-after"));
  if (h > 0) return h;
  for (const k of ["retryAfter", "retry_after", "retryAfterSecs", "retryAfterSec"]) {
    const v = Number(body[k]);
    if (v > 0) return v;
  }
  return typeof body.error === "string" ? parseRetryText(body.error) : undefined;
}

/** Which of Spark's faucet limits refused: one wallet per hour, per IP per day, or the global daily cap. */
export function faucetScope(error: string): "wallet" | "ip" | "global" | null {
  if (/daily cap/i.test(error)) return "global";
  if (/from your network/i.test(error)) return "ip";
  if (/wallet already used/i.test(error)) return "wallet";
  return null;
}

// When Spark's faucet says its daily cap (or this network's quota) is used up, don't call it again before the
// time it gave: go straight to Solding's fallback. Kept in localStorage so a reload doesn't hammer it either.
const BLOCK_KEY = "solding.sparkFaucetBlocked.v1";

function readBlock(): { until: number; error: string } | null {
  try {
    const b = JSON.parse(localStorage.getItem(BLOCK_KEY) ?? "null") as { until: number; error: string } | null;
    return b && b.until > Date.now() ? b : null;
  } catch {
    return null;
  }
}

function writeBlock(error: string, sec: number) {
  try {
    localStorage.setItem(BLOCK_KEY, JSON.stringify({ until: Date.now() + sec * 1000, error }));
  } catch {
    /* storage blocked */
  }
}

/** 1,000 mUSDC from Spark's faucet (creates the token account; works for a 0-SOL wallet). */
export async function claimMusdc(wallet: PublicKey | string): Promise<FundResult> {
  const blocked = typeof window !== "undefined" ? readBlock() : null;
  if (blocked) {
    const sec = Math.ceil((blocked.until - Date.now()) / 1000);
    return { ok: false, error: `mUSDC faucet: ${blocked.error} (not asked again before then)`, status: 429, retryAfterSec: sec };
  }
  try {
    const res = await fetch(SPARK_FAUCET_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: wallet.toString(), role: "player" }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = String(body.error ?? res.statusText);
      const ra = retryAfter(res.headers, body);
      const scope = faucetScope(msg);
      if (res.status === 429 && ra && (scope === "global" || scope === "ip")) writeBlock(msg, ra);
      return { ok: false, error: `mUSDC faucet: ${msg}`, status: res.status, retryAfterSec: ra };
    }
    return { ok: true, signature: String(body.signature), amount: Number(body.amount) || 1000 };
  } catch (e) {
    return { ok: false, error: `mUSDC faucet unreachable: ${e instanceof Error ? e.message : e}`, status: 0 };
  }
}

/** Why /api/sponsor skipped one part of a request (machine code + technical text). */
export interface SponsorSkip {
  code: string;
  error: string;
}

export type SponsorResult =
  | { ok: true; signature: string; sol: number; musdc: number; solSkip?: SponsorSkip; musdcSkip?: SponsorSkip }
  | {
      ok: false;
      error: string;
      /** HTTP status, 0 = network error / unreachable. */
      status: number;
      code?: string;
      retryAfterSec?: number;
      solSkip?: SponsorSkip;
      musdcSkip?: SponsorSkip;
    };

/**
 * Solding's sponsor (/api/sponsor): devnet SOL for fees (once per wallet) and/or the fallback play money when
 * Spark's faucet refuses (once per wallet per day), in ONE transaction.
 */
export async function claimSponsor(wallet: PublicKey | string, want: { sol: boolean; musdc: boolean }): Promise<SponsorResult> {
  try {
    const res = await fetch("/api/sponsor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: wallet.toString(), sol: want.sol, musdc: want.musdc }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const solSkip = body.solSkip as SponsorSkip | undefined;
    const musdcSkip = body.musdcSkip as SponsorSkip | undefined;
    if (!res.ok)
      return {
        ok: false,
        error: `Solding sponsor: ${String(body.error ?? res.statusText)}`,
        status: res.status,
        code: typeof body.code === "string" ? body.code : undefined,
        retryAfterSec: retryAfter(res.headers, body),
        solSkip,
        musdcSkip,
      };
    return { ok: true, signature: String(body.signature), sol: Number(body.sol) || 0, musdc: Number(body.musdc) || 0, solSkip, musdcSkip };
  } catch (e) {
    return { ok: false, error: `Solding sponsor unreachable: ${e instanceof Error ? e.message : e}`, status: 0 };
  }
}

/** 0.01 devnet SOL from Solding's sponsor wallet (once per wallet, rate-limited per IP). */
export async function claimSol(wallet: PublicKey | string): Promise<FundResult> {
  const r = await claimSponsor(wallet, { sol: true, musdc: false });
  return r.ok ? { ok: true, signature: r.signature, amount: r.sol } : { ok: false, error: r.error, status: r.status, retryAfterSec: r.retryAfterSec };
}

/** Everything one funding run did: Spark's faucet (null = not needed) and Solding's sponsor (null = not needed). */
export interface FundingOutcome {
  needUsdc: boolean;
  needSol: boolean;
  spark: FundResult | null;
  sponsor: SponsorResult | null;
}

/**
 * Add what's missing: play money from Spark's faucet first; if it refuses, Solding's fallback play money; fee SOL
 * from Solding's sponsor. The SOL step always runs, whatever the faucet says. `onStep` reports progress.
 */
export async function fundAccount(
  wallet: PublicKey | string,
  need: { usdc: boolean; sol: boolean },
  onStep?: (step: 2 | 3) => void,
): Promise<FundingOutcome> {
  let spark: FundResult | null = null;
  if (need.usdc) {
    onStep?.(2);
    spark = await claimMusdc(wallet);
  }
  const fallback = need.usdc && spark !== null && !spark.ok;
  let sponsor: SponsorResult | null = null;
  if (need.sol || fallback) {
    onStep?.(need.sol ? 3 : 2);
    sponsor = await claimSponsor(wallet, { sol: need.sol, musdc: fallback });
  }
  return { needUsdc: need.usdc, needSol: need.sol, spark, sponsor };
}
