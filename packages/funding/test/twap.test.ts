import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { FundingMarketSpec, FundingSample } from "../../core/types.ts";
import { makeSample } from "../src/normalize.ts";
import { appendSamples, readSamples } from "../src/store.ts";
import { canonicalJson, computeResolution, computeResolutionDetailed, roundApr, samplesSha256, sha256Hex } from "../src/twap.ts";

const T0 = Date.UTC(2026, 11, 6, 17) / 1000; // 2026-12-06T17:00Z
const H = 3600;

function hourly(n: number, rate: (i: number) => number, opts: Partial<FundingSample> = {}): FundingSample[] {
  return Array.from({ length: n }, (_, i) => ({
    ...makeSample({ venue: "phoenix", asset: "SOL", market: "SOL", ts: T0 + i * H, rateRaw: rate(i), intervalSec: H, kind: "settled" }),
    ...opts,
  }));
}

const spec = (over: Partial<FundingMarketSpec> = {}): FundingMarketSpec => ({
  id: "SOL-phoenix-gt10-20261206T1700Z-24h",
  venue: "phoenix",
  asset: "SOL",
  strikeApr: 0.1,
  windowStart: T0,
  windowEnd: T0 + 24 * H,
  question: "test",
  ...over,
});

test("TWAP = mean hourly rate x 8760 over [start, end)", () => {
  // 12 h at 0.0000125 (10.95 %) + 12 h at 0.0000025 (2.19 %) -> 6.57 %
  const s = hourly(24, (i) => (i < 12 ? 0.0000125 : 0.0000025));
  const r = computeResolution(s, spec());
  assert.equal(r.sampleCount, 24);
  assert.equal(r.twapApr, 0.0657);
  assert.equal(r.outcome, "NO");
  assert.equal(computeResolution(s, spec({ strikeApr: 0.05 })).outcome, "YES");
});

test("window is half-open: ts == windowStart counts, ts == windowEnd does not", () => {
  const s = hourly(25, (i) => (i === 24 ? 1 : 0.0000125)); // huge outlier exactly at windowEnd
  const r = computeResolution(s, spec());
  assert.equal(r.sampleCount, 24);
  assert.equal(r.twapApr, 0.1095);
  const before = makeSample({ venue: "phoenix", asset: "SOL", market: "SOL", ts: T0 - H, rateRaw: 1, intervalSec: H, kind: "settled" });
  assert.equal(computeResolution([before, ...s], spec()).twapApr, 0.1095);
});

test("ignores predicted samples and other venues/assets", () => {
  const s = [
    ...hourly(24, () => 0.0000125),
    ...hourly(24, () => 0.01, { kind: "predicted" }),
    ...hourly(24, () => 0.01, { venue: "pacifica" }),
    ...hourly(24, () => 0.01, { asset: "BTC" }),
  ];
  const r = computeResolution(s, spec());
  assert.equal(r.sampleCount, 24);
  assert.equal(r.twapApr, 0.1095);
});

test("strictly greater: TWAP equal to strike resolves NO", () => {
  const r = computeResolution(hourly(24, () => 0.0000125), spec({ strikeApr: 0.1095 }));
  assert.equal(r.twapApr, 0.1095);
  assert.equal(r.outcome, "NO");
});

test("negative funding works and rounds without -0", () => {
  const r = computeResolution(hourly(24, () => -0.00002), spec({ strikeApr: 0 }));
  assert.equal(r.twapApr, -0.1752);
  assert.equal(r.outcome, "NO");
  assert.equal(roundApr(-1e-9), 0);
  assert.ok(Object.is(roundApr(-1e-9), 0));
  assert.equal(roundApr(0.12345650000001), 0.123457);
  assert.equal(roundApr(-0.12345650000001), -0.123457);
});

test("INVALID below 80 % coverage; valid at exactly 80 %", () => {
  const s = hourly(24, () => 0.0000125);
  const keep = (n: number) => s.filter((_, i) => i < n);
  // 19/24 = 79.2 % -> INVALID ; 20/24 = 83.3 % -> valid
  assert.equal(computeResolution(keep(19), spec()).outcome, "INVALID");
  assert.equal(computeResolution(keep(20), spec()).outcome, "YES");
  // 6 h window: 4/6 = 66.7 % INVALID, 5/6 = 83.3 % valid
  const six = spec({ windowEnd: T0 + 6 * H });
  assert.equal(computeResolution(keep(4), six).outcome, "INVALID");
  assert.equal(computeResolution(keep(5), six).outcome, "YES");
  // exactly 80 %: 10 h window, 8 samples
  assert.equal(computeResolution(keep(8), spec({ windowEnd: T0 + 10 * H })).outcome, "YES");
  const none = computeResolution([], spec());
  assert.deepEqual([none.outcome, none.sampleCount, none.twapApr], ["INVALID", 0, 0]);
  assert.equal(none.samplesSha256, sha256Hex("[]"));
});

test("duplicates: identical collapse, conflicting throw", () => {
  const s = hourly(24, () => 0.0000125);
  assert.equal(computeResolution([...s, ...s], spec()).sampleCount, 24);
  const bad = { ...s[3], rateRaw: 0.00002, rateHourly: 0.00002, apr: 0.1752 };
  assert.throws(() => computeResolution([...s, bad], spec()), /conflicting/);
});

test("rejects windows not aligned to whole hours", () => {
  assert.throws(() => computeResolution([], spec({ windowStart: T0 + 1 })), /aligned/);
  assert.throws(() => computeResolution([], spec({ windowEnd: T0 })), /bad window/);
});

test("hash: independent of input order and key order; equals sha256 of the published canonical bytes", () => {
  const s = hourly(24, (i) => 0.00001 + i * 1e-7);
  const shuffled = [...s].reverse();
  const reKeyed = s.map((x) => Object.fromEntries(Object.entries(x).reverse()) as unknown as FundingSample);
  const d = computeResolutionDetailed(s, spec());
  assert.equal(computeResolution(shuffled, spec()).samplesSha256, d.resolution.samplesSha256);
  assert.equal(computeResolution(reKeyed, spec()).samplesSha256, d.resolution.samplesSha256);
  assert.equal(sha256Hex(d.canonical), d.resolution.samplesSha256);
  assert.equal(samplesSha256(shuffled), d.resolution.samplesSha256);
  assert.ok(d.canonical.startsWith('[{"apr":'));
  assert.ok(!/\s/.test(d.canonical));
});

test("hash: pinned value (changing canonical form or sample normalization breaks published proofs)", () => {
  const one = hourly(2, () => 0.0000125);
  assert.equal(
    canonicalJson(one),
    '[{"apr":0.1095,"asset":"SOL","intervalSec":3600,"kind":"settled","market":"SOL","rateHourly":0.0000125,"rateRaw":0.0000125,"ts":1796576400,"venue":"phoenix"},' +
      '{"apr":0.1095,"asset":"SOL","intervalSec":3600,"kind":"settled","market":"SOL","rateHourly":0.0000125,"rateRaw":0.0000125,"ts":1796580000,"venue":"phoenix"}]',
  );
  assert.equal(samplesSha256(one), PINNED);
});
const PINNED = "1b48183c4af7e107065d296be5239fedebc183b63d596d10ebcd9085073a6fa1";

test("store: append dedups by ts, keeps first value, file sorted", () => {
  const dir = mkdtempSync(join(tmpdir(), "solding-"));
  try {
    const s = hourly(5, () => 0.0000125);
    assert.deepEqual(appendSamples("phoenix", "SOL", s.slice(2), dir), { added: 3, conflicts: 0, total: 3 });
    assert.deepEqual(appendSamples("phoenix", "SOL", s, dir), { added: 2, conflicts: 0, total: 5 });
    const changed = { ...s[0], rateRaw: 0.00002, rateHourly: 0.00002, apr: 0.1752 };
    assert.deepEqual(appendSamples("phoenix", "SOL", [changed], dir), { added: 0, conflicts: 1, total: 5 });
    const back = readSamples("phoenix", "SOL", dir);
    assert.deepEqual(back.map((x) => x.ts), s.map((x) => x.ts));
    assert.equal(back[0].rateRaw, 0.0000125);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
