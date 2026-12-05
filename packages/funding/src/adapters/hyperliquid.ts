// Hyperliquid (reference venue). Public info API, no key.
// POST https://api.hyperliquid.xyz/info
//   {"type":"fundingHistory","coin":"SOL","startTime":ms,"endTime":ms} -> [{coin,fundingRate,premium,time(ms)}], max 500/page
//   {"type":"predictedFundings"} -> [[coin, [[venueName,{fundingRate,nextFundingTime,fundingIntervalHours}],...]],...]
// fundingRate is the HOURLY rate as a fraction; positive = longs pay shorts.

import type { Asset, FundingSample } from "../../../core/types.ts";
import { fetchJson } from "../http.ts";
import { makeSample, nextBoundary, parseNum, snapTs } from "../normalize.ts";
import type { VenueAdapter } from "./types.ts";

const URL = "https://api.hyperliquid.xyz/info";
const INTERVAL = 3600;
const PAGE = 500;

export interface HlFundingRow {
  coin: string;
  fundingRate: string;
  premium?: string;
  time: number;
}
export type HlPredicted = [string, [string, { fundingRate: string; nextFundingTime: number; fundingIntervalHours: number } | null][]][];

export function parseHlHistory(rows: HlFundingRow[], asset: Asset): FundingSample[] {
  return rows
    .filter((r) => r.coin === asset)
    .map((r) =>
      makeSample({
        venue: "hyperliquid",
        asset,
        market: asset,
        ts: snapTs(r.time / 1000, INTERVAL),
        rateRaw: parseNum(r.fundingRate, "hl fundingRate"),
        intervalSec: INTERVAL,
        kind: "settled",
      }),
    );
}

export function parseHlPredicted(data: HlPredicted, asset: Asset, nowSec: number): FundingSample {
  const entry = data.find(([coin]) => coin === asset);
  const hl = entry?.[1].find(([v]) => v === "HlPerp")?.[1];
  if (!hl) throw new Error(`hyperliquid: no HlPerp prediction for ${asset}`);
  const intervalSec = (hl.fundingIntervalHours || 1) * 3600;
  return makeSample({
    venue: "hyperliquid",
    asset,
    market: asset,
    // HL's nextFundingTime can lag (still shows the boundary just passed); use the next boundary after now.
    ts: nextBoundary(nowSec, intervalSec),
    rateRaw: parseNum(hl.fundingRate, "hl predicted fundingRate"),
    intervalSec,
    kind: "predicted",
  });
}

export const hyperliquid: VenueAdapter = {
  venue: "hyperliquid",
  market: (asset) => asset,
  async fetchSettled(asset, startSec, endSec) {
    const out: FundingSample[] = [];
    let cursor = startSec * 1000;
    const endMs = endSec * 1000;
    while (cursor < endMs) {
      const rows = await fetchJson<HlFundingRow[]>(URL, {
        method: "POST",
        body: JSON.stringify({ type: "fundingHistory", coin: asset, startTime: cursor, endTime: endMs }),
      });
      out.push(...parseHlHistory(rows, asset));
      if (rows.length < PAGE) break;
      cursor = rows[rows.length - 1].time + 1;
    }
    return out;
  },
  async fetchPredicted(asset) {
    const data = await fetchJson<HlPredicted>(URL, { method: "POST", body: JSON.stringify({ type: "predictedFundings" }) });
    return parseHlPredicted(data, asset, Date.now() / 1000);
  },
};
