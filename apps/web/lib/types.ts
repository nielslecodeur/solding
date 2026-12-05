// COPY of ../../../packages/core/types.ts (the shared contract). Kept as a copy rather than a cross-folder import
// so apps/web builds standalone (Turbopack root + Vercel root directory = apps/web). Keep in sync by hand:
//   cp packages/core/types.ts apps/web/lib/types.ts  (then re-add this header)

// Shared contract between packages. Change only with the coordinator's agreement.

export type Venue = "hyperliquid" | "pacifica" | "phoenix";
export type Asset = "SOL" | "BTC" | "ETH";

/** One funding observation, normalized. */
export interface FundingSample {
  venue: Venue;
  asset: Asset;
  /** Venue's own market symbol, e.g. "SOL", "SOL-PERP". */
  market: string;
  /** Unix seconds of the funding period (settlement or observation time). */
  ts: number;
  /** Rate as published for one venue interval, as a fraction (0.0001 = 0.01 %). */
  rateRaw: number;
  /** Length of the venue's funding interval, in seconds (3600 = hourly). */
  intervalSec: number;
  /** Equivalent hourly rate, as a fraction. */
  rateHourly: number;
  /** Annualized rate, as a fraction (0.10 = 10 % APR) = rateHourly * 24 * 365. */
  apr: number;
  /** "settled" = realized historical funding; "predicted" = current/next estimate. */
  kind: "settled" | "predicted";
}

/** Definition of one binary funding market. YES wins if TWAP APR > strikeApr. */
export interface FundingMarketSpec {
  id: string; // e.g. "SOL-phoenix-gt10-20261206T1700Z-24h"
  venue: Venue;
  asset: Asset;
  strikeApr: number; // fraction, 0.10 = 10 %
  windowStart: number; // unix seconds
  windowEnd: number; // unix seconds (= pm-AMM endTs)
  question: string; // human-readable, English
}

/** Result of resolving one market. */
export interface FundingResolution {
  marketId: string;
  twapApr: number;
  sampleCount: number;
  outcome: "YES" | "NO" | "INVALID";
  samplesSha256: string; // hash of the canonical JSON of the samples used
}
