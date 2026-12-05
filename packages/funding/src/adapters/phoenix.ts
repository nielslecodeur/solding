// Phoenix Perps ("Phoenix Eternal", Solana). Public REST, no key. Base https://perp-api.phoenix.trade
//   GET /v1/funding/{symbol}/rates?startTime=ms&endTime=ms&limit<=10000  (range <= 1 year; returns the newest
//       `limit` points of the range, ascending) -> {marketId,symbol,rates:[{timestamp(unix s),fundingRatePercentage}]}
//   GET /v1/market/{symbol}/stats/latest -> {timestamp_ms,current_funding_rate,eight_hour_funding_rate,annualized_funding_rate,...}
// Symbols are "SOL","BTC","ETH" ("SOL-PERP" -> 404). Funding settles HOURLY (fundingIntervalSeconds=3600).
// All rate fields are PERCENT per hour: 0.001215 => 0.001215 % = 1.215e-5 per hour. Verified against
// /v1/funding/overview: fundingAmountPerUnit / markPrice = 0.0007 / 57.61 = 1.215e-5. Positive = longs pay shorts.

import type { Asset, FundingSample } from "../../../core/types.ts";
import { fetchJson } from "../http.ts";
import { makeSample, nextBoundary, parseNum, snapTs } from "../normalize.ts";
import type { VenueAdapter } from "./types.ts";

const BASE = "https://perp-api.phoenix.trade";
const INTERVAL = 3600;
const CHUNK_SEC = 9000 * 3600; // < 10000-point limit, < 1 year range

export interface PhxRates {
  symbol: string;
  rates: { timestamp: number | string; fundingRatePercentage: string }[];
}
export interface PhxStats {
  symbol: string;
  timestamp_ms: string | number;
  current_funding_rate: number;
}

function toSec(t: number | string): number {
  if (typeof t === "number") return t > 1e12 ? t / 1000 : t;
  if (/^\d+$/.test(t)) return toSec(Number(t));
  const ms = Date.parse(t); // OpenAPI says ISO 8601; live API returns unix seconds. Accept both.
  if (!Number.isFinite(ms)) throw new Error(`phoenix: bad timestamp ${t}`);
  return ms / 1000;
}

export function parsePhxRates(j: PhxRates, asset: Asset): FundingSample[] {
  return j.rates.map((r) =>
    makeSample({
      venue: "phoenix",
      asset,
      market: j.symbol,
      ts: snapTs(toSec(r.timestamp), INTERVAL),
      rateRaw: parseNum(r.fundingRatePercentage, "phoenix fundingRatePercentage") / 100,
      intervalSec: INTERVAL,
      kind: "settled",
    }),
  );
}

export function parsePhxPredicted(j: PhxStats, asset: Asset): FundingSample {
  return makeSample({
    venue: "phoenix",
    asset,
    market: j.symbol,
    ts: nextBoundary(Number(j.timestamp_ms) / 1000, INTERVAL),
    rateRaw: parseNum(j.current_funding_rate, "phoenix current_funding_rate") / 100,
    intervalSec: INTERVAL,
    kind: "predicted",
  });
}

export const phoenix: VenueAdapter = {
  venue: "phoenix",
  market: (asset) => asset,
  async fetchSettled(asset, startSec, endSec) {
    const out: FundingSample[] = [];
    for (let a = startSec; a <= endSec; a += CHUNK_SEC) {
      const b = Math.min(endSec, a + CHUNK_SEC - 1);
      // pad by 60 s each side: raw stamps can be a second past the boundary
      const q = `startTime=${(a - 60) * 1000}&endTime=${(b + 60) * 1000}&limit=10000`;
      out.push(...parsePhxRates(await fetchJson<PhxRates>(`${BASE}/v1/funding/${asset}/rates?${q}`), asset));
    }
    return out.filter((s) => s.ts >= startSec && s.ts <= endSec);
  },
  async fetchPredicted(asset) {
    return parsePhxPredicted(await fetchJson<PhxStats>(`${BASE}/v1/market/${asset}/stats/latest`), asset);
  },
};
