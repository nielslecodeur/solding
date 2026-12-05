import type { FundingSample } from "./types";

/**
 * Canonical JSON of resolution samples: array sorted by ts, fixed key order, no whitespace.
 * sha256(canonicalSamplesJson(samples)) is the hash written in the resolution memo.
 * INTEGRATION: must match the keeper's canonicalization (docs/RESOLUTION.md) byte for byte.
 */
export function canonicalSamplesJson(samples: FundingSample[]): string {
  const keys: (keyof FundingSample)[] = ["venue", "asset", "market", "ts", "rateRaw", "intervalSec", "rateHourly", "apr", "kind"];
  const rows = [...samples].sort((a, b) => a.ts - b.ts).map((s) => Object.fromEntries(keys.map((k) => [k, s[k]])));
  return JSON.stringify(rows);
}
