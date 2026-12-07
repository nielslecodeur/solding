// Pure copy / validation helpers: share-link validation ("I called it" only for a real win), sign-aware funding
// pay/earn for the hedge calculator, money formatting and strike wording. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { fundingVerb, netFunding, pctVs, usd } from "../lib/format";
import { sharePath, sideMeans } from "../lib/positions";
import { parseShare, shareVerdict } from "../lib/share";

const ID = "SOL-phoenix-gt10.95-20261206T1700Z-24h";
const q = (o: Record<string, string>) => (k: string) => o[k] ?? null;
const ok = { m: ID, side: "YES", paid: "5.00", got: "12.50" };

test("parseShare: valid links keep working (sharePath round trip)", () => {
  const url = new URL(`https://x.test${sharePath({ specId: ID, side: "YES", paid: 5, got: 12.5 })}`);
  const p = parseShare((k) => url.searchParams.get(k));
  assert.ok(p);
  assert.equal(p.spec.id, ID);
  assert.equal(p.side, "YES");
  assert.equal(p.paid, 5);
  assert.equal(p.got, 12.5);
  assert.ok(parseShare(q({ ...ok, got: "0" })), "collected 0 is allowed");
});

test("parseShare: rejects implausible amounts and bad params", () => {
  for (const bad of [
    { paid: "-5" },
    { paid: "0" },
    { paid: "" },
    { paid: "abc" },
    { paid: "Infinity" },
    { paid: "2000000" },
    { got: "-1" },
    { got: "99999999" },
    { paid: "1", got: "5000" }, // > 1,000x
    { side: "MAYBE" },
    { m: "nope" },
  ]) {
    assert.equal(parseShare(q({ ...ok, ...bad } as Record<string, string>)), null, JSON.stringify(bad));
  }
});

test("shareVerdict: 'I called it' only when the market settled on the shared side", () => {
  const resolved = (outcome: "YES" | "NO") => ({ status: "resolved" as const, resolution: { outcome } as never });
  assert.equal(shareVerdict({ side: "YES" }, resolved("YES")), "called");
  assert.equal(shareVerdict({ side: "NO" }, resolved("NO")), "called");
  assert.equal(shareVerdict({ side: "YES" }, resolved("NO")), "neutral");
  assert.equal(shareVerdict({ side: "YES" }, { status: "open", resolution: null }), "neutral");
  assert.equal(shareVerdict({ side: "YES" }, { status: "closed", resolution: null }), "neutral");
  assert.equal(shareVerdict({ side: "YES" }, null), "neutral");
  assert.equal(shareVerdict({ side: "YES" }, undefined), "neutral");
});

test("netFunding / fundingVerb: a long EARNS when funding is negative", () => {
  const longNeg = netFunding("long", -0.0924, 100_000, 24);
  assert.ok(longNeg > 0);
  assert.equal(fundingVerb(longNeg), "earn");
  assert.equal(usd(Math.abs(longNeg), 2), "$25.32");
  assert.equal(fundingVerb(netFunding("long", 0.1095, 100_000, 24)), "pay");
  assert.equal(fundingVerb(netFunding("short", 0.1095, 100_000, 24)), "earn");
  assert.equal(fundingVerb(netFunding("short", -0.05, 100_000, 24)), "pay");
  assert.equal(fundingVerb(netFunding("long", 0, 100_000, 24)), null);
});

test("usd never prints -$0.00", () => {
  assert.equal(usd(-0.001, 2), "$0.00");
  assert.equal(usd(-0, 2), "$0.00");
  assert.equal(usd(-0.4), "$0");
  assert.equal(usd(-1.234, 2), "-$1.23");
});

test("pctVs: more decimals right at the strike", () => {
  assert.equal(pctVs(0.1102, 0.1095), "11.02%");
  assert.equal(pctVs(0.10951, 0.1095), "10.951%");
  assert.equal(pctVs(0.109505, 0.1095), "10.9505%");
  assert.equal(pctVs(0.1095, 0.1095), "10.950%");
});

test("sideMeans: never 'normal', 10% strike stated as is", () => {
  for (const k of [0.1, 0.1095, 0.12])
    for (const s of ["YES", "NO"] as const) assert.doesNotMatch(sideMeans(s, k), /normal/i, `${s} ${k}`);
  assert.equal(sideMeans("YES", 0.1095), "funding runs hot (above the Phoenix baseline)");
  assert.equal(sideMeans("NO", 0.1), "funding averages 10% APR or less");
});
