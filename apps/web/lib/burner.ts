// "Try with a burner wallet": a throwaway devnet keypair kept in localStorage, so a judge can trade in one click.
// The keypair is real (web3.js Keypair), the balances are MOCK until the Spark kit is wired.
import { Keypair } from "@solana/web3.js";

export interface Burner {
  publicKey: string;
  secretKey: number[]; // devnet throwaway only — never use for real funds
  musdc: number;
  sol: number;
  /** true while funding is simulated. */
  mock: boolean;
}

const KEY = "solding.burner.v1";

export function loadBurner(): Burner | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Burner) : null;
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

export async function createBurner(): Promise<Burner> {
  const kp = Keypair.generate();
  // TODO(pm-amm burner kit): replace the mock balances below with the Spark pm-AMM builder kit burner flow,
  // which funds a fresh devnet wallet with 1,000 mUSDC + 0.02 SOL. Expected shape:
  //   const { musdc, sol } = await fundBurner(kp.publicKey);   // from packages/pmamm
  //   return { publicKey, secretKey, musdc, sol, mock: false };
  const b: Burner = {
    publicKey: kp.publicKey.toBase58(),
    secretKey: Array.from(kp.secretKey),
    musdc: 1000,
    sol: 0.02,
    mock: true,
  };
  saveBurner(b);
  return b;
}
