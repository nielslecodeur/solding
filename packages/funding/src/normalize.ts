import type { Asset, FundingSample, Venue } from "../../core/types.ts";

export const ASSETS: readonly Asset[] = ["SOL", "BTC", "ETH"];
export const VENUES: readonly Venue[] = ["hyperliquid", "pacifica", "phoenix"];
export const HOURS_PER_YEAR = 24 * 365;

/** Trim float noise (e.g. 1.2150000000000001e-5) so stored values and hashes stay clean. */
export function clean(x: number): number {
  return Number(x.toPrecision(12));
}

export function parseNum(v: unknown, what: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new Error(`bad number for ${what}: ${JSON.stringify(v)}`);
  return n;
}

/**
 * Venues stamp settlements a few ms to ~4 s after the boundary (HL ...400031 ms, Pacifica ...203593 ms,
 * Phoenix ...001 s). Snap to the nearest interval boundary so ts is a stable dedup key.
 */
export function snapTs(sec: number, intervalSec: number): number {
  return Math.round(sec / intervalSec) * intervalSec;
}

/** Next settlement boundary strictly after `sec`. */
export function nextBoundary(sec: number, intervalSec: number): number {
  return (Math.floor(sec / intervalSec) + 1) * intervalSec;
}

export function makeSample(p: {
  venue: Venue;
  asset: Asset;
  market: string;
  ts: number;
  rateRaw: number;
  intervalSec: number;
  kind: FundingSample["kind"];
}): FundingSample {
  const rateRaw = clean(p.rateRaw);
  const rateHourly = clean((rateRaw * 3600) / p.intervalSec);
  return {
    venue: p.venue,
    asset: p.asset,
    market: p.market,
    ts: p.ts,
    rateRaw,
    intervalSec: p.intervalSec,
    rateHourly,
    apr: clean(rateHourly * HOURS_PER_YEAR),
    kind: p.kind,
  };
}

export function isAsset(s: string): s is Asset {
  return (ASSETS as readonly string[]).includes(s);
}
export function isVenue(s: string): s is Venue {
  return (VENUES as readonly string[]).includes(s);
}
