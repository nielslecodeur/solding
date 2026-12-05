// JSONL sample store: data/samples/<venue>-<asset>.jsonl, settled samples only, one per ts, sorted by ts.

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Asset, FundingSample, Venue } from "../../core/types.ts";
import { canonicalJson } from "./twap.ts";

export const DATA_DIR = process.env.SOLDING_DATA_DIR ?? resolve(import.meta.dirname, "..", "data");

export function samplesPath(venue: Venue, asset: Asset, dataDir = DATA_DIR): string {
  return join(dataDir, "samples", `${venue}-${asset}.jsonl`);
}

export function readSamples(venue: Venue, asset: Asset, dataDir = DATA_DIR): FundingSample[] {
  const p = samplesPath(venue, asset, dataDir);
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as FundingSample);
}

export interface MergeResult {
  added: number;
  conflicts: number;
  total: number;
}

/**
 * Merge new settled samples into the file. Existing records are immutable: a different value for an existing
 * ts is counted as a conflict and ignored (first published value wins). Rewrites the file sorted, atomically.
 */
export function appendSamples(venue: Venue, asset: Asset, fresh: FundingSample[], dataDir = DATA_DIR): MergeResult {
  const byTs = new Map(readSamples(venue, asset, dataDir).map((s) => [s.ts, s] as const));
  let added = 0;
  let conflicts = 0;
  for (const s of fresh) {
    if (s.kind !== "settled" || s.venue !== venue || s.asset !== asset) continue;
    const prev = byTs.get(s.ts);
    if (!prev) {
      byTs.set(s.ts, s);
      added++;
    } else if (canonicalJson(prev) !== canonicalJson(s)) conflicts++;
  }
  const p = samplesPath(venue, asset, dataDir);
  if (added > 0) {
    mkdirSync(join(dataDir, "samples"), { recursive: true });
    const body = [...byTs.values()].sort((a, b) => a.ts - b.ts).map((s) => canonicalJson(s) + "\n").join("");
    writeFileSync(p + ".tmp", body);
    renameSync(p + ".tmp", p);
  }
  return { added, conflicts, total: byTs.size };
}
