// Solana RPC access, shared by server and browser. DEVNET ONLY.
//   server : RPC_URL (private, e.g. a Helius devnet URL with key) -> NEXT_PUBLIC_RPC_URL -> public devnet
//   browser: NEXT_PUBLIC_RPC_URL if set, else this app's /api/rpc proxy (keeps a keyed RPC_URL server-side)
// Every Connection retries 429 / 5xx / network errors with exponential backoff + jitter, and nothing here uses
// websockets (confirmation is polled), so the proxy works.
import { Connection, type Commitment } from "@solana/web3.js";
import { PUBLIC_DEVNET_RPC } from "./constants";

export function assertDevnet(url: string): string {
  if (/mainnet/i.test(url)) throw new Error("Solding web is devnet-only: refusing a mainnet RPC URL");
  return url;
}

export function serverRpcUrl(): string {
  return assertDevnet(process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || PUBLIC_DEVNET_RPC);
}

export function browserRpcUrl(): string {
  const pub = process.env.NEXT_PUBLIC_RPC_URL;
  if (pub) return assertDevnet(pub);
  if (typeof window === "undefined") return PUBLIC_DEVNET_RPC; // SSR placeholder, never used for calls
  return `${window.location.origin}/api/rpc`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with retry on 429 / 5xx / network errors (honors Retry-After, capped). */
export async function retryingFetch(input: RequestInfo | URL, init?: RequestInit, tries = 5): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(input, init);
      if ((res.status === 429 || res.status >= 500) && attempt < tries) {
        const ra = Number(res.headers.get("retry-after"));
        const base = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 8) * 1000 : 400 * 2 ** attempt;
        await sleep(base + Math.random() * 300);
        continue;
      }
      return res;
    } catch (e) {
      if (attempt >= tries || (e instanceof Error && e.name === "AbortError")) throw e;
      await sleep(400 * 2 ** attempt + Math.random() * 300);
    }
  }
}

export function makeConnection(url: string, commitment: Commitment = "confirmed"): Connection {
  return new Connection(url, {
    commitment,
    disableRetryOnRateLimit: true, // retryingFetch handles it (with jitter, and also 5xx)
    fetch: (input, init) => retryingFetch(input as RequestInfo, init as RequestInit),
  });
}
