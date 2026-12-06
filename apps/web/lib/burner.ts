// "Practice account" (UI name; technically a burner wallet): a throwaway DEVNET keypair kept in this browser's localStorage, so a judge can trade
// in one click without installing a wallet. Funding:
//   - mUSDC: Spark's pm-AMM faucet, called FROM THE BROWSER (it allows CORS), so each visitor uses their own
//     IP quota (1,000 mUSDC per wallet per hour, ~5 claims per IP per day).
//   - SOL:   Spark's faucet SOL drip is empty, so our /api/sponsor route sends 0.01 SOL once per wallet.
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

function retryAfter(res: Response, body: Record<string, unknown>): number | undefined {
  const h = Number(res.headers.get("retry-after"));
  if (h > 0) return h;
  for (const k of ["retryAfter", "retry_after", "retryAfterSecs", "retryAfterSec"]) {
    const v = Number(body[k]);
    if (v > 0) return v;
  }
  return undefined;
}

/** 1,000 mUSDC from Spark's faucet (creates the token account; works for a 0-SOL wallet). */
export async function claimMusdc(wallet: PublicKey | string): Promise<FundResult> {
  try {
    const res = await fetch(SPARK_FAUCET_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: wallet.toString(), role: "player" }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const ra = retryAfter(res, body);
      const wait = ra ? ` Retry in ${Math.ceil(ra / 60)} min.` : "";
      return { ok: false, error: `mUSDC faucet: ${String(body.error ?? res.statusText)}.${wait}`, status: res.status, retryAfterSec: ra };
    }
    return { ok: true, signature: String(body.signature), amount: Number(body.amount) };
  } catch (e) {
    return { ok: false, error: `mUSDC faucet unreachable: ${e instanceof Error ? e.message : e}`, status: 0 };
  }
}

/** 0.01 devnet SOL from Solding's sponsor wallet (once per wallet, rate-limited per IP). */
export async function claimSol(wallet: PublicKey | string): Promise<FundResult> {
  try {
    const res = await fetch("/api/sponsor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: wallet.toString() }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: `SOL sponsor: ${String(body.error ?? res.statusText)}`, status: res.status, retryAfterSec: retryAfter(res, body) };
    return { ok: true, signature: String(body.signature), amount: Number(body.sol) };
  } catch (e) {
    return { ok: false, error: `SOL sponsor unreachable: ${e instanceof Error ? e.message : e}`, status: 0 };
  }
}
