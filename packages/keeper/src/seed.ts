// Seed price of a new market: the empirical frequency of YES over the last 30 days of Phoenix history,
// shrunk toward 50 % so a short sample never seeds an extreme price.
//   pEmp = share of all hour-aligned windows of the same length (rolling, 1 h step, full coverage) whose TWAP
//          APR, computed with the exact resolution rule, is > strike
//   p    = 0.5 + seedShrink * (pEmp - 0.5), clamped to [seedMinBps, seedMaxBps], rounded to 1 %

import { computeResolution, type FundingSample } from "../../funding/src/index.ts";
import { CONFIG } from "./config.ts";
import type { PlannedSpec } from "./specs.ts";

export interface SeedPrice {
  bps: number;
  pEmp: number | null;
  windows: number;
  basis: string;
}

export function seedPriceFor(spec: PlannedSpec, history: FundingSample[] | undefined, asOf: number): SeedPrice {
  const fallback = (why: string): SeedPrice => ({ bps: 5000, pEmp: null, windows: 0, basis: `50 % (${why})` });
  if (!history || history.length === 0) return fallback("no history");
  const len = spec.windowEnd - spec.windowStart;
  const from = asOf - CONFIG.seedLookbackDays * 86400;
  const hist = history.filter((s) => s.ts >= from && s.ts < asOf);
  if (hist.length === 0) return fallback("no history");
  const first = Math.ceil(Math.min(...hist.map((s) => s.ts)) / 3600) * 3600;
  const last = Math.floor(asOf / 3600) * 3600;
  let n = 0;
  let yes = 0;
  for (let ws = first; ws + len <= last; ws += 3600) {
    const r = computeResolution(hist, { ...spec, id: "seed", windowStart: ws, windowEnd: ws + len });
    if (r.outcome === "INVALID") continue;
    n++;
    if (r.outcome === "YES") yes++;
  }
  if (n < 24) return fallback(`only ${n} windows`);
  const pEmp = yes / n;
  const p = 0.5 + CONFIG.seedShrink * (pEmp - 0.5);
  const bps = Math.min(CONFIG.seedMaxBps, Math.max(CONFIG.seedMinBps, Math.round(p * 100) * 100));
  return {
    bps,
    pEmp: +pEmp.toFixed(4),
    windows: n,
    basis: `${CONFIG.seedLookbackDays}d Phoenix history: ${yes}/${n} rolling ${len / 3600}h windows > strike (${(pEmp * 100).toFixed(1)} %), shrunk ${CONFIG.seedShrink} toward 50 %`,
  };
}
