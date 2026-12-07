// /stats aggregation (pure): traders / trades / volume from ledger events, market counts, sponsor-funded accounts,
// daily buckets. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateStats, LAUNCH_TS, type SponsorTransfer, type StatsEvent, type StatsMarket } from "../lib/stats";

const KEEPER = "keeper";
const SPONSOR = "sponsor";
const D = 86_400;
const t0 = LAUNCH_TS + 3600; // Dec 5, 01:00 UTC

const ev = (trader: string, usdc: number, ts: number, kind: StatsEvent["kind"] = "swap", market = "m1"): StatsEvent => ({ trader, usdc, ts, kind, market });
const markets: StatsMarket[] = [
  { address: "m1", status: "resolved", outcome: "YES", hashMatchesMemo: true },
  { address: "m2", status: "resolved", outcome: "NO", hashMatchesMemo: true },
  { address: "m3", status: "resolved", outcome: "INVALID", hashMatchesMemo: null },
  { address: "m4", status: "open", outcome: null, hashMatchesMemo: null },
  { address: "m5", status: "closed", outcome: null, hashMatchesMemo: null },
];
const tx = (signature: string, memo: string, recipients: string[]): SponsorTransfer => ({ signature, ts: t0, memo, recipients });

test("aggregateStats: counts swaps only, excludes keeper and sponsor, volume = |mUSDC| moved", () => {
  const s = aggregateStats(
    {
      events: [
        ev("alice", -10, t0), // buy
        ev("alice", 4.5, t0 + 60), // sell
        ev("bob", -2.25, t0 + D, "swap", "m2"),
        ev("bob", 7, t0 + D, "claim", "m2"), // payout: not a trade, not volume
        ev(KEEPER, -1000, t0), // excluded even if the input has it
        ev(SPONSOR, -5, t0),
        ev("carol", -1, t0, "swap", "unknown-market"), // still a trade, but not a "market traded"
      ],
      markets,
      sponsor: [],
      excluded: [KEEPER, SPONSOR],
    },
    t0 + 2 * D,
  );
  assert.equal(s.traders, 3);
  assert.equal(s.trades, 4);
  assert.equal(s.volumeUsdc, 17.75);
  assert.equal(s.claims, 1);
  assert.equal(s.markets.traded, 2);
  assert.equal(s.firstTradeTs, t0);
  assert.equal(s.lastTradeTs, t0 + D);
});

test("aggregateStats: markets created / settled YES-NO / proofs / open / awaiting", () => {
  const s = aggregateStats({ events: [], markets, sponsor: [], excluded: [] }, t0);
  assert.deepEqual(s.markets, { created: 5, traded: 0, settled: 3, settledYes: 1, settledNo: 2, proofsMatching: 2, open: 1, awaiting: 1 });
  assert.equal(s.traders, 0);
  assert.equal(s.volumeUsdc, 0);
  assert.equal(s.firstTradeTs, null);
});

test("aggregateStats: practice accounts = unique recipients of memo-tagged sponsor transfers", () => {
  const s = aggregateStats(
    {
      events: [],
      markets: [],
      sponsor: [
        tx("a", "[18] solding:sponsor:v1", ["w1"]),
        tx("b", "[24] solding:sponsor:musdc:v1", ["w1"]), // same wallet again: one account
        tx("c", "[43] solding:sponsor:v1 solding:sponsor:musdc:v1", ["w2"]),
        tx("d", "some other memo", ["w3"]), // not ours
        tx("e", "[18] solding:sponsor:v1", [SPONSOR]), // never count the sponsor itself
      ],
      excluded: [KEEPER, SPONSOR],
    },
    t0,
  );
  assert.deepEqual(s.practice, { accounts: 2, transfers: 4, solTransfers: 3, musdcTransfers: 2 });
});

test("aggregateStats: one zero-filled bucket per UTC day from launch to today", () => {
  const s = aggregateStats(
    { events: [ev("alice", -1, t0), ev("bob", -2, t0 + 5), ev("alice", -3, t0 + 2 * D), ev("zed", -1, 0)], markets: [], sponsor: [], excluded: [] },
    t0 + 2 * D + 60,
  );
  assert.deepEqual(
    s.daily.map((d) => [d.day - LAUNCH_TS, d.trades, d.traders, d.volumeUsdc]),
    [
      [0, 2, 2, 3],
      [D, 0, 0, 0],
      [2 * D, 1, 1, 3],
    ],
  );
  assert.equal(s.trades, 4, "a trade with an unknown time still counts, it just isn't charted");
});
