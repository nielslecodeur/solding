// Resolution math. The rule implemented here is specified for humans in docs/RESOLUTION.md; keep them in sync.

import { createHash } from "node:crypto";
import type { FundingMarketSpec, FundingResolution, FundingSample } from "../../core/types.ts";
import { HOURS_PER_YEAR } from "./normalize.ts";

/** Minimum fraction of the window that must be covered by settled samples, else INVALID. See RESOLUTION.md. */
export const MIN_COVERAGE = 0.8;
/** twapApr is rounded (half away from zero) to this many decimals of a fraction: 1e-6 = 0.0001 % APR. */
export const APR_DECIMALS = 6;

export interface ResolutionDetail {
  resolution: FundingResolution;
  /** Samples that counted, sorted by ts. samplesSha256 = sha256(canonicalJson(used)). */
  used: FundingSample[];
  /** Exact bytes that were hashed. */
  canonical: string;
  coverage: number;
  expectedSamples: number;
  twapHourly: number;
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

/** Hash of a sample set: samples sorted by ts, canonical JSON, sha256 hex. */
export function samplesSha256(samples: FundingSample[]): string {
  return sha256Hex(canonicalJson([...samples].sort((a, b) => a.ts - b.ts)));
}

export function roundApr(x: number): number {
  const f = 10 ** APR_DECIMALS;
  const r = (Math.sign(x) * Math.round(Math.abs(x) * f)) / f;
  return r === 0 ? 0 : r; // no -0
}

function checkSpec(spec: Pick<FundingMarketSpec, "windowStart" | "windowEnd">): void {
  const { windowStart: a, windowEnd: b } = spec;
  if (!Number.isInteger(a) || !Number.isInteger(b) || b <= a) throw new Error(`bad window [${a}, ${b})`);
  if (a % 3600 !== 0 || b % 3600 !== 0) throw new Error(`window must be aligned to whole UTC hours: [${a}, ${b})`);
}

/**
 * Samples that count for a market: same venue + asset, kind "settled", windowStart <= ts < windowEnd,
 * deduplicated by ts (identical duplicates collapse; conflicting duplicates throw), sorted by ts.
 */
export function selectWindowSamples(samples: FundingSample[], spec: FundingMarketSpec): FundingSample[] {
  checkSpec(spec);
  const byTs = new Map<number, FundingSample>();
  for (const s of samples) {
    if (s.venue !== spec.venue || s.asset !== spec.asset || s.kind !== "settled") continue;
    if (!(s.ts >= spec.windowStart && s.ts < spec.windowEnd)) continue;
    const prev = byTs.get(s.ts);
    if (prev && canonicalJson(prev) !== canonicalJson(s)) {
      throw new Error(`conflicting samples for ${s.venue}/${s.asset} at ts=${s.ts}`);
    }
    byTs.set(s.ts, s);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

export function computeResolutionDetailed(
  samples: FundingSample[],
  spec: FundingMarketSpec,
  minCoverage = MIN_COVERAGE,
): ResolutionDetail {
  const used = selectWindowSamples(samples, spec);
  const windowSec = spec.windowEnd - spec.windowStart;
  // Time-weighted: each settled sample covers intervalSec seconds. With hourly venues this is the plain mean.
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

export function computeResolution(samples: FundingSample[], spec: FundingMarketSpec, minCoverage = MIN_COVERAGE): FundingResolution {
  return computeResolutionDetailed(samples, spec, minCoverage).resolution;
}
