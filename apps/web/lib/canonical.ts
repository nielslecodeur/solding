// SERVER-ONLY. Canonical JSON of resolution samples = the exact bytes whose sha256 is written in the resolution
// memo: samples sorted by ts, object keys sorted, no whitespace, no trailing newline (docs/RESOLUTION.md §6).
// Same function as packages/funding canonicalJson (checked byte for byte by test/canonical.test.ts).
import type { FundingSample } from "./types";
import { canonicalJson } from "./funding/core";

export function canonicalSamplesJson(samples: FundingSample[]): string {
  return canonicalJson([...samples].sort((a, b) => a.ts - b.ts));
}
