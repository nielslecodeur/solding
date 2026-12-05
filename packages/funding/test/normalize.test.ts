import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHlHistory, parseHlPredicted, type HlFundingRow, type HlPredicted } from "../src/adapters/hyperliquid.ts";
import { parsePacHistory, parsePacPredicted, type PacHistory, type PacPrices } from "../src/adapters/pacifica.ts";
import { parsePhxPredicted, parsePhxRates, type PhxRates, type PhxStats } from "../src/adapters/phoenix.ts";
import { snapTs } from "../src/normalize.ts";

const fx = <T>(name: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as T;
const close = (a: number, b: number, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("snapTs snaps ms/second jitter to the hour boundary", () => {
  assert.equal(snapTs(1796396400.031, 3600), 1796396400);
  assert.equal(snapTs(1793898001, 3600), 1793898000);
  assert.equal(snapTs(1796479203.593, 3600), 1796479200);
});

test("hyperliquid: fundingHistory is an hourly fraction; 0.0000125/h = 10.95% APR", () => {
  const s = parseHlHistory(fx<HlFundingRow[]>("hl-fundingHistory-SOL.json"), "SOL");
  assert.equal(s.length, 4);
  assert.deepEqual(
    s.map((x) => x.ts),
    [1796468400, 1796472000, 1796475600, 1796479200],
  );
  const first = s[0];
  assert.equal(first.venue, "hyperliquid");
  assert.equal(first.market, "SOL");
  assert.equal(first.kind, "settled");
  assert.equal(first.intervalSec, 3600);
  assert.equal(first.rateRaw, 0.0000125);
  assert.equal(first.rateHourly, 0.0000125);
  assert.equal(first.apr, 0.1095);
  assert.equal(s[2].rateRaw, 0.0000059676);
  close(s[2].apr, 0.0000059676 * 8760);
});

test("hyperliquid: predicted uses the HlPerp entry (not Binance/Bybit 8h) and the next boundary", () => {
  const now = 1796480553;
  const p = parseHlPredicted(fx<HlPredicted>("hl-predictedFundings.json"), "BTC", now);
  assert.equal(p.kind, "predicted");
  assert.equal(p.rateHourly, 0.0000125);
  assert.equal(p.ts, 1796482800);
});

test("pacifica: history is newest-first hourly fraction; created_at ms snapped", () => {
  const s = parsePacHistory(fx<PacHistory>("pacifica-history-BTC.json"), "BTC");
  assert.equal(s[0].ts, 1796479200);
  assert.equal(s[0].rateRaw, 0.00001015);
  assert.equal(s[0].rateHourly, 0.00001015);
  close(s[0].apr, 0.088914);
  assert.equal(s[1].ts, 1796475600);
  assert.equal(s[1].apr, 0.1095);
});

test("pacifica: predicted = next_funding from /info/prices", () => {
  const p = parsePacPredicted(fx<PacPrices>("pacifica-prices.json"), "SOL");
  assert.equal(p.kind, "predicted");
  assert.equal(p.rateHourly, 0.0000125);
  assert.equal(p.ts, 1796482800);
});

test("phoenix: fundingRatePercentage is PERCENT per hour -> divide by 100", () => {
  const s = parsePhxRates(fx<PhxRates>("phoenix-rates-SOL.json"), "SOL");
  assert.equal(s.length, 4);
  assert.equal(s[0].ts, 1796468400);
  assert.equal(s[0].rateRaw, 0.00001411);
  assert.equal(s[0].rateHourly, 0.00001411);
  close(s[0].apr, 0.1236036);
});

test("phoenix: units cross-check against /funding/overview (fundingAmountPerUnit / markPrice)", () => {
  const rates = parsePhxRates(fx<PhxRates>("phoenix-rates-SOL.json"), "SOL");
  const ov = fx<{ points: { timestamp: number; fundingAmountPerUnit: string; markPrice: string }[] }>("phoenix-overview-SOL.json");
  for (const p of ov.points) {
    const r = rates.find((x) => x.ts === p.timestamp);
    assert.ok(r, `missing ts ${p.timestamp}`);
    const implied = Number(p.fundingAmountPerUnit) / Number(p.markPrice);
    // fundingAmountPerUnit is quantized to 1e-4 USDC; 0.5e-4 / 57 ~ 9e-7 tolerance
    assert.ok(Math.abs(implied - r.rateHourly) < 1e-6, `${implied} vs ${r.rateHourly}`);
  }
});

test("phoenix: accepts ISO and +1 s timestamps", () => {
  const s = parsePhxRates(
    { symbol: "SOL", rates: [
      { timestamp: 1793898001, fundingRatePercentage: "0.001329" },
      { timestamp: "2026-12-05T13:00:00Z", fundingRatePercentage: "-0.000500" },
    ] },
    "SOL",
  );
  assert.equal(s[0].ts, 1793898000);
  assert.equal(s[1].ts, Date.parse("2026-12-05T13:00:00Z") / 1000);
  assert.equal(s[1].rateHourly, -0.000005);
});

test("phoenix: predicted = stats/latest current_funding_rate (percent/h), consistent with its own annualized field", () => {
  const raw = fx<PhxStats & { annualized_funding_rate: number }>("phoenix-stats-SOL.json");
  const p = parsePhxPredicted(raw, "SOL");
  assert.equal(p.kind, "predicted");
  close(p.apr * 100, raw.annualized_funding_rate, 1e-6);
  assert.equal(p.ts, 1796482800);
});
