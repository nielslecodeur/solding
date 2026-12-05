// The market lineup and every keeper knob, in one place. Edit this file to trim or extend the lineup.
// Rules behind these values: docs/RESOLUTION.md (resolution) and docs/KEEPER.md (operations).

import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Asset, Venue } from "../../core/types.ts";

export interface Series {
  /** Short name used in logs and state.json. */
  name: string;
  assets: Asset[];
  /** Strikes as APR fractions (0.1095 = 10.95 %). YES iff TWAP APR > strike. */
  strikes: number[];
  /** Window length in hours. */
  hours: number;
  /** UTC hours at which windows start. */
  startHoursUtc: number[];
  /** Create the market this long before windowStart (trading runs from creation to windowStart). */
  leadSec: number;
  /** Never create a market with less trading time than this before windowStart. */
  minTradingSec: number;
}

export const CONFIG = {
  /** Markets are on Phoenix funding only (Solana venue). Other venues are shown in the UI as comparison. */
  venue: "phoenix" as Venue,
  series: [
    {
      name: "daily",
      assets: ["SOL", "BTC", "ETH"],
      strikes: [0.1, 0.1095],
      hours: 24,
      startHoursUtc: [17],
      leadSec: 24 * 3600,
      minTradingSec: 3 * 3600,
    },
    {
      name: "6h",
      assets: ["SOL"],
      strikes: [0.1095],
      hours: 6,
      startHoursUtc: [0, 6, 12, 18],
      leadSec: 6 * 3600,
      minTradingSec: 1 * 3600,
    },
  ] satisfies Series[] as Series[],

  /** mUSDC deposited as initial liquidity in each market (recovered after close/resolution). */
  seedUsdc: 300,
  /** Seed price: shrunk empirical P(YES) over the last `seedLookbackDays` of Phoenix history (see seed.ts). */
  seedLookbackDays: 30,
  seedShrink: 0.8, // p = 0.5 + seedShrink * (pEmp - 0.5)  -> pEmp 0 -> 10 %, pEmp 1 -> 90 %
  seedMinBps: 1000,
  seedMaxBps: 9000,

  /** Resolve no earlier than windowEnd + this. */
  resolveDelaySec: 5 * 60,
  /** If coverage < 80 %, keep retrying (each tick) until windowEnd + this, then resolve with what is there. */
  resolveRetrySec: 6 * 3600,

  /** Safety limits. */
  maxCreatesPerTick: 12,
  minSolReserve: 0.1, // stop creating below this (a creation costs ~0.028 SOL)
  solPerCreate: 0.03,

  /** Faucet policy (1,000 mUSDC / claim; limits 1 / wallet / hour, 5 / IP / day). */
  faucet: {
    amount: 1000,
    minIntervalSec: 61 * 60,
    maxClaimsPer24h: 5, // the per-IP limit; claims by other tools on this machine are logged in data/faucet.json too
    /** Claim when the balance cannot cover the creations due this tick, or falls under this floor. */
    floorUsdc: 600,
  },

  /** How far back to look for markets to resolve/redeem when the registry is missing entries. */
  rescanDays: 7,
} as const;

export const KEEPER_DIR = resolve(import.meta.dirname, "..");
export const DATA_DIR = process.env.SOLDING_KEEPER_DATA ?? join(KEEPER_DIR, "data");
export const LOG_DIR = join(KEEPER_DIR, "logs");
export const KEY_DIR = process.env.SOLDING_KEY_DIR ?? join(homedir(), ".config", "solding");
export const KEEPER_KEY = join(KEY_DIR, "devnet-keeper.json");
/** Optional: a dedicated devnet RPC URL (e.g. Helius) in this file, or in env RPC_URL. Never committed. */
export const RPC_URL_FILE = join(KEY_DIR, "rpc-url.txt");
