// SERVER-ONLY. COPY of packages/funding/src/normalize.ts + twap.ts (the resolution math), so apps/web builds
// standalone on Vercel. Must stay BYTE-IDENTICAL in behavior: test/canonical.test.ts checks the hash against the
// funding package's own output and its archived samples. Rule for humans: docs/RESOLUTION.md.
import { createHash } from "node:crypto";
import type { Asset, FundingMarketSpec, FundingResolution, FundingSample, Venue } from "../types";

export const HOURS_PER_YEAR = 24 * 365;
/** Minimum fraction of the window covered by settled samples; below it the market resolves NO (see RESOLUTION.md). */
export const MIN_COVERAGE = 0.8;
export const APR_DECIMALS = 6;

/** Trim float noise (e.g. 1.2150000000000001e-5) so stored values and hashes stay clean. */
export function clean(x: number): number {
  return Number(x.toPrecision(12));
}

export function parseNum(v: unknown, what: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new Error(`bad number for ${what}: ${JSON.stringify(v)}`);
  return n;
}

/** Snap a settlement stamp to the nearest interval boundary. */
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

/** JSON with object keys sorted recursively and no whitespace. Numbers use JS shortest round-trip form. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") {
    if (typeof v === "number" && !Number.isFinite(v)) throw new Error("canonicalJson: non-finite number");
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

export function roundApr(x: number): number {
  const f = 10 ** APR_DECIMALS;
  const r = (Math.sign(x) * Math.round(Math.abs(x) * f)) / f;
  return r === 0 ? 0 : r;
}

export interface ResolutionDetail {
  resolution: FundingResolution;
  used: FundingSample[];
  canonical: string;
  coverage: number;
  expectedSamples: number;
  twapHourly: number;
}

export function selectWindowSamples(samples: FundingSample[], spec: FundingMarketSpec): FundingSample[] {
  const { windowStart: a, windowEnd: b } = spec;
  if (!Number.isInteger(a) || !Number.isInteger(b) || b <= a) throw new Error(`bad window [${a}, ${b})`);
  if (a % 3600 !== 0 || b % 3600 !== 0) throw new Error(`window must be aligned to whole UTC hours: [${a}, ${b})`);
  const byTs = new Map<number, FundingSample>();
  for (const s of samples) {
    if (s.venue !== spec.venue || s.asset !== spec.asset || s.kind !== "settled") continue;
    if (!(s.ts >= spec.windowStart && s.ts < spec.windowEnd)) continue;
    const prev = byTs.get(s.ts);
    if (prev && canonicalJson(prev) !== canonicalJson(s)) throw new Error(`conflicting samples for ${s.venue}/${s.asset} at ts=${s.ts}`);
    byTs.set(s.ts, s);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

/**
 * Same as packages/funding computeResolutionDetailed. `outcome` keeps the funding package's "INVALID" for
 * coverage < 80 %; on-chain the keeper resolves those markets NO (pm-AMM has no void outcome).
 */
export function computeResolutionDetailed(samples: FundingSample[], spec: FundingMarketSpec, minCoverage = MIN_COVERAGE): ResolutionDetail {
  const used = selectWindowSamples(samples, spec);
  const windowSec = spec.windowEnd - spec.windowStart;
  let wSum = 0;
  let rSum = 0;
  for (const s of used) {
    wSum += s.intervalSec;
    rSum += s.rateHourly * s.intervalSec;
  }
  const twapHourly = wSum > 0 ? rSum / wSum : 0;
  const twapApr = roundApr(twapHourly * HOURS_PER_YEAR);
  const coverage = Math.min(1, wSum / windowSec);
  const outcome: FundingResolution["outcome"] =
    used.length === 0 || coverage < minCoverage ? "INVALID" : twapApr > spec.strikeApr ? "YES" : "NO";
  const canonical = canonicalJson(used);
  return {
    resolution: { marketId: spec.id, twapApr, sampleCount: used.length, outcome, samplesSha256: sha256Hex(canonical) },
    used,
    canonical,
    coverage,
    expectedSamples: Math.round(windowSec / 3600),
    twapHourly,
  };
}
