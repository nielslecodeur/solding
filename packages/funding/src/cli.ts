#!/usr/bin/env node
// Usage (from packages/funding):
//   node src/cli.ts collect [--venues hyperliquid,pacifica,phoenix] [--assets SOL,BTC,ETH] [--hours 48]
//   node src/cli.ts latest  [--venues ...] [--assets ...] [--json]
//   node src/cli.ts resolve --venue phoenix --asset SOL --start 2026-12-06T17:00Z --end 2026-12-07T17:00Z --strike 0.10
//                           [--source api|file] [--out data/resolutions]
//   node src/cli.ts hash <file>          sha256 of a file's bytes (to verify a published samples file)

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Asset, FundingMarketSpec, FundingSample, Venue } from "../../core/types.ts";
import { ADAPTERS } from "./adapters/index.ts";
import { ASSETS, VENUES, isAsset, isVenue } from "./normalize.ts";
import { DATA_DIR, appendSamples, readSamples } from "./store.ts";
import { computeResolutionDetailed } from "./twap.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    venues: { type: "string" },
    assets: { type: "string" },
    hours: { type: "string" },
    json: { type: "boolean" },
    venue: { type: "string" },
    asset: { type: "string" },
    start: { type: "string" },
    end: { type: "string" },
    strike: { type: "string" },
    source: { type: "string" },
    out: { type: "string" },
  },
});

function listArg<T extends string>(raw: string | undefined, all: readonly T[], ok: (s: string) => s is T): T[] {
  if (!raw) return [...all];
  const xs = raw.split(",").map((s) => s.trim());
  for (const x of xs) if (!ok(x)) throw new Error(`unknown value "${x}" (allowed: ${all.join(", ")})`);
  return xs as T[];
}

function parseTime(s: string | undefined, name: string): number {
  if (!s) throw new Error(`--${name} is required`);
  if (/^\d+$/.test(s)) return Number(s);
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) throw new Error(`--${name}: cannot parse time "${s}"`);
  return Math.floor(ms / 1000);
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const iso = (sec: number) => new Date(sec * 1000).toISOString().replace(":00.000Z", "Z");

async function collect(): Promise<number> {
  const venues = listArg(values.venues, VENUES, isVenue);
  const assets = listArg(values.assets, ASSETS, isAsset);
  const hours = Number(values.hours ?? 48);
  const now = Math.floor(Date.now() / 1000);
  const start = now - hours * 3600;
  let failures = 0;
  const latest: FundingSample[] = [];
  for (const v of venues) {
    for (const a of assets) {
      try {
        const settled = await ADAPTERS[v].fetchSettled(a, start, now);
        const r = appendSamples(v, a, settled);
        console.log(`${v.padEnd(11)} ${a}  fetched=${settled.length} added=${r.added} total=${r.total}` + (r.conflicts ? ` CONFLICTS=${r.conflicts}` : ""));
        latest.push(await ADAPTERS[v].fetchPredicted(a));
      } catch (e) {
        failures++;
        console.error(`${v} ${a} FAILED: ${(e as Error).message}`);
      }
    }
  }
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, "latest.json"), JSON.stringify({ generatedAt: now, predicted: latest }, null, 2) + "\n");
  return failures ? 1 : 0;
}

async function latest(): Promise<number> {
  const venues = listArg(values.venues, VENUES, isVenue);
  const assets = listArg(values.assets, ASSETS, isAsset);
  const now = Math.floor(Date.now() / 1000);
  const rows: Record<string, string | number>[] = [];
  let failures = 0;
  for (const v of venues) {
    for (const a of assets) {
      try {
        const settled = (await ADAPTERS[v].fetchSettled(a, now - 6 * 3600, now)).sort((x, y) => x.ts - y.ts);
        const last = settled.at(-1);
        const pred = await ADAPTERS[v].fetchPredicted(a);
        rows.push({
          venue: v,
          asset: a,
          lastSettledAt: last ? iso(last.ts) : "-",
          lastSettledApr: last ? pct(last.apr) : "-",
          predictedApr: pct(pred.apr),
          predictedHourly: `${(pred.rateHourly * 100).toFixed(6)}%`,
        });
      } catch (e) {
        failures++;
        rows.push({ venue: v, asset: a, error: (e as Error).message.slice(0, 80) });
      }
    }
  }
  if (values.json) console.log(JSON.stringify(rows, null, 2));
  else console.table(rows);
  return failures ? 1 : 0;
}

async function resolveCmd(): Promise<number> {
  const venue = values.venue;
  const asset = values.asset;
  if (!venue || !isVenue(venue)) throw new Error("--venue hyperliquid|pacifica|phoenix is required");
  if (!asset || !isAsset(asset)) throw new Error("--asset SOL|BTC|ETH is required");
  const windowStart = parseTime(values.start, "start");
  const windowEnd = parseTime(values.end, "end");
  const strikeApr = Number(values.strike);
  if (!Number.isFinite(strikeApr)) throw new Error("--strike (fraction, e.g. 0.10) is required");
  const hours = Math.round((windowEnd - windowStart) / 3600);
  const id = `${asset}-${venue}-gt${+(strikeApr * 100).toFixed(4)}-${iso(windowStart).replace(/[-:]/g, "")}-${hours}h`;
  const spec: FundingMarketSpec = {
    id,
    venue: venue as Venue,
    asset: asset as Asset,
    strikeApr,
    windowStart,
    windowEnd,
    question: `Will ${asset} funding on ${venue}, TWAP over ${iso(windowStart)} to ${iso(windowEnd)}, be > ${pct(strikeApr)} APR?`,
  };
  const source = values.source ?? "api";
  const samples =
    source === "file" ? readSamples(spec.venue, spec.asset) : await ADAPTERS[spec.venue].fetchSettled(spec.asset, windowStart, windowEnd);
  const d = computeResolutionDetailed(samples, spec);
  const outDir = values.out ?? join(DATA_DIR, "resolutions");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${id}.samples.json`), d.canonical); // exact hashed bytes, no trailing newline
  const report = { spec, resolution: d.resolution, coverage: d.coverage, expectedSamples: d.expectedSamples, source };
  writeFileSync(join(outDir, `${id}.json`), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  return 0;
}

function hashCmd(): number {
  const f = positionals[1];
  if (!f) throw new Error("usage: hash <file>");
  const h = createHash("sha256").update(readFileSync(f)).digest("hex");
  console.log(h);
  return 0;
}

const cmd = positionals[0];
const handlers: Record<string, () => number | Promise<number>> = { collect, latest, resolve: resolveCmd, hash: hashCmd };
if (!cmd || !handlers[cmd]) {
  console.error("usage: node src/cli.ts <collect|latest|resolve|hash> [options]  (see header of src/cli.ts)");
  process.exit(2);
}
try {
  process.exitCode = await handlers[cmd]();
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
