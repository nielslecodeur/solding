// Pacifica (Solana perps). Public REST, no key. Base https://api.pacifica.fi/api/v1
//   GET /funding_rate/history?symbol=SOL&limit<=4000[&cursor=]  -> newest first, cursor pagination, no time filter
//       {success,data:[{oracle_price,bid_impact_price,ask_impact_price,funding_rate,next_funding_rate,created_at(ms)}],next_cursor,has_more}
//   GET /info/prices -> {data:[{symbol,funding,next_funding,mark,oracle,open_interest,timestamp(ms),...}]}
// Funding settles HOURLY; funding_rate is the hourly rate as a fraction (formula is the 8h premium/8);
// positive = longs pay shorts. Rate limit: 125 credits / 60 s rolling per unidentified IP (1 credit per GET).

import type { Asset, FundingSample } from "../../../core/types.ts";
import { fetchJson } from "../http.ts";
import { makeSample, nextBoundary, parseNum, snapTs } from "../normalize.ts";
import type { VenueAdapter } from "./types.ts";

const BASE = "https://api.pacifica.fi/api/v1";
const INTERVAL = 3600;
const MAX_LIMIT = 4000;

export interface PacHistory {
  success: boolean;
  data: { funding_rate: string; next_funding_rate: string; created_at: number }[];
  next_cursor?: string | null;
  has_more?: boolean;
}
export interface PacPrices {
  success: boolean;
  data: { symbol: string; funding: string; next_funding: string; timestamp: number }[];
}

export function parsePacHistory(j: PacHistory, asset: Asset): FundingSample[] {
  if (!j.success) throw new Error("pacifica: history success=false");
  return j.data.map((r) =>
    makeSample({
      venue: "pacifica",
      asset,
      market: asset,
      ts: snapTs(r.created_at / 1000, INTERVAL),
      rateRaw: parseNum(r.funding_rate, "pacifica funding_rate"),
      intervalSec: INTERVAL,
      kind: "settled",
    }),
  );
}

export function parsePacPredicted(j: PacPrices, asset: Asset): FundingSample {
  const r = j.data.find((x) => x.symbol === asset);
  if (!r) throw new Error(`pacifica: no price row for ${asset}`);
  return makeSample({
    venue: "pacifica",
    asset,
    market: asset,
    ts: nextBoundary(r.timestamp / 1000, INTERVAL),
    rateRaw: parseNum(r.next_funding, "pacifica next_funding"),
    intervalSec: INTERVAL,
    kind: "predicted",
  });
}

export const pacifica: VenueAdapter = {
  venue: "pacifica",
  market: (asset) => asset,
  async fetchSettled(asset, startSec, endSec) {
    const out: FundingSample[] = [];
    const hoursBack = Math.ceil((Date.now() / 1000 - startSec) / 3600) + 2;
    const limit = Math.min(MAX_LIMIT, Math.max(10, hoursBack));
    let cursor: string | null | undefined;
    for (;;) {
      const q = `symbol=${asset}&limit=${limit}` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
      const j = await fetchJson<PacHistory>(`${BASE}/funding_rate/history?${q}`);
      const rows = parsePacHistory(j, asset);
      out.push(...rows);
      const oldest = rows.length ? Math.min(...rows.map((s) => s.ts)) : -Infinity;
      if (!j.has_more || !j.next_cursor || oldest < startSec) break;
      cursor = j.next_cursor;
    }
    return out.filter((s) => s.ts >= startSec && s.ts <= endSec);
  },
  async fetchPredicted(asset) {
    return parsePacPredicted(await fetchJson<PacPrices>(`${BASE}/info/prices`), asset);
  },
};
