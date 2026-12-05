// The web app recomputes resolution samples itself (Vercel has no access to the keeper's files). Its hash must be
// BYTE-IDENTICAL to packages/funding / the keeper. Run: npm test  (ONLINE=0 skips the venue API checks).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { canonicalJson, computeResolutionDetailed } from "../lib/funding/core";
import { parsePhxRates, phoenix } from "../lib/funding/adapters";
import { specFromId } from "../lib/lineup";
import type { FundingMarketSpec, FundingSample } from "../lib/types";

const REPO = resolve(__dirname, "..", "..", "..");
const FUNDING = join(REPO, "packages", "funding");
const KEEPER_RES = join(REPO, "packages", "keeper", "data", "resolutions");
const ONLINE = process.env.ONLINE !== "0";
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const H = 3600;

function archiveWindow(): { spec: FundingMarketSpec; lines: string[] } | null {
  const f = join(FUNDING, "data", "samples", "phoenix-SOL.jsonl");
  if (!existsSync(f)) return null;
  const lines = readFileSync(f, "utf8").split("\n").filter(Boolean);
  const byTs = new Map(lines.map((l) => [JSON.parse(l).ts as number, l]));
  // A full 24 h window ending at the last 17:00Z that is at least 2 days old.
  const end = Math.floor((Date.now() / 1000 - 2 * 86400 - 17 * H) / 86400) * 86400 + 17 * H;
  const start = end - 24 * H;
  const win: string[] = [];
  for (let t = start; t < end; t += H) if (byTs.has(t)) win.push(byTs.get(t)!);
  if (win.length < 24) return null;
  const spec: FundingMarketSpec = { id: "archive-check", venue: "phoenix", asset: "SOL", strikeApr: 0.1, windowStart: start, windowEnd: end, question: "" };
  return { spec, lines: win };
}

test("canonical JSON is byte-identical to packages/funding's archived samples", (t) => {
  const a = archiveWindow();
  if (!a) return t.skip("no funding archive in this checkout");
  // Each archived line is canonicalJson(sample) written by packages/funding, so the canonical array is "[" + join + "]".
  const expected = `[${a.lines.join(",")}]`;
  const samples = a.lines.map((l) => JSON.parse(l) as FundingSample);
  const d = computeResolutionDetailed(samples, a.spec);
  assert.equal(d.canonical, expected);
  assert.equal(d.resolution.samplesSha256, sha(expected));
  assert.equal(d.resolution.sampleCount, 24);
});

test("same output as packages/funding's own code on the Phoenix fixture", async (t) => {
  const fixture = join(FUNDING, "test", "fixtures", "phoenix-rates-SOL.json");
  if (!existsSync(fixture)) return t.skip("no funding package in this checkout");
  const j = JSON.parse(readFileSync(fixture, "utf8"));
  const theirs = await import(pathToFileURL(join(FUNDING, "src", "adapters", "phoenix.ts")).href);
  const theirTwap = await import(pathToFileURL(join(FUNDING, "src", "twap.ts")).href);
  const ours = parsePhxRates(j, "SOL");
  assert.equal(canonicalJson(ours), theirTwap.canonicalJson(theirs.parsePhxRates(j, "SOL")));
  const ts = ours.map((s) => s.ts).sort((x, y) => x - y);
  const spec: FundingMarketSpec = { id: "fixture", venue: "phoenix", asset: "SOL", strikeApr: 0.1095, windowStart: ts[0], windowEnd: ts[ts.length - 1] + H, question: "" };
  assert.deepEqual(computeResolutionDetailed(ours, spec).resolution, theirTwap.computeResolution(theirs.parsePhxRates(j, "SOL"), spec));
});

test("recomputing from the live Phoenix API gives the archived hash", { skip: !ONLINE }, async (t) => {
  const a = archiveWindow();
  if (!a) return t.skip("no funding archive in this checkout");
  const live = await phoenix.fetchSettled("SOL", a.spec.windowStart, a.spec.windowEnd);
  const d = computeResolutionDetailed(live, a.spec);
  assert.equal(d.resolution.samplesSha256, sha(`[${a.lines.join(",")}]`));
});

test("keeper resolution artifacts: file bytes == our canonical JSON, and == recomputation from the venue", async (t) => {
  if (!existsSync(KEEPER_RES)) return t.skip("no keeper resolutions yet");
  const files = readdirSync(KEEPER_RES).filter((f) => f.endsWith(".samples.json"));
  if (!files.length) return t.skip("no keeper resolutions yet");
  for (const f of files) {
    const bytes = readFileSync(join(KEEPER_RES, f));
    const samples = JSON.parse(bytes.toString("utf8")) as FundingSample[];
    assert.equal(canonicalJson(samples), bytes.toString("utf8"), `${f}: canonical bytes`);
    const metaFile = join(KEEPER_RES, f.replace(/\.samples\.json$/, ".json"));
    if (!existsSync(metaFile)) continue;
    const meta = JSON.parse(readFileSync(metaFile, "utf8"));
    const memoSha: string | undefined = meta.resolution?.samplesSha256 ?? meta.samplesSha256;
    if (memoSha) assert.equal(sha(bytes), memoSha, `${f}: sha256 of the file == published samplesSha256`);
    const id: string = meta.spec?.id ?? meta.marketId ?? f.replace(/\.samples\.json$/, "");
    const spec = specFromId(id) ?? (meta.spec as FundingMarketSpec | undefined);
    if (!ONLINE || !spec) continue;
    const live = await phoenix.fetchSettled(spec.asset, spec.windowStart, spec.windowEnd);
    const d = computeResolutionDetailed(live, spec);
    assert.equal(d.resolution.samplesSha256, sha(bytes), `${f}: web recomputation from the Phoenix API`);
    t.diagnostic(`${id}: ${d.resolution.samplesSha256} OK (${d.resolution.sampleCount} samples)`);
  }
});
