// SERVER-ONLY. COPY of packages/funding/src/adapters/{phoenix,hyperliquid,pacifica}.ts (parsing kept identical so
// the samples, hence the hashes, are byte-identical). Endpoints and units: docs/VENUES.md.
import type { Asset, FundingSample, Venue } from "../types";
import { fetchJson } from "../server/http";
import { cached } from "../server/cache";
import { makeSample, nextBoundary, parseNum, snapTs } from "./core";

const H = 3600;

export interface VenueAdapter {
  venue: Venue;
  /** Settled funding with snapped ts in [startSec, endSec]. */
  fetchSettled(asset: Asset, startSec: number, endSec: number): Promise<FundingSample[]>;
  /** Current/next-interval estimate; ts = next settlement boundary. */
  fetchPredicted(asset: Asset): Promise<FundingSample>;
}

// ---------- Phoenix ----------
const PHX = "https://perp-api.phoenix.trade";
const PHX_CHUNK = 9000 * H;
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
  const ms = Date.parse(t);
  if (!Number.isFinite(ms)) throw new Error(`phoenix: bad timestamp ${t}`);
  return ms / 1000;
}
export function parsePhxRates(j: PhxRates, asset: Asset): FundingSample[] {
  return j.rates.map((r) =>
    makeSample({
      venue: "phoenix",
      asset,
      market: j.symbol,
      ts: snapTs(toSec(r.timestamp), H),
      rateRaw: parseNum(r.fundingRatePercentage, "phoenix fundingRatePercentage") / 100,
      intervalSec: H,
      kind: "settled",
    }),
  );
}
export const phoenix: VenueAdapter = {
  venue: "phoenix",
  async fetchSettled(asset, startSec, endSec) {
    const out: FundingSample[] = [];
    for (let a = startSec; a <= endSec; a += PHX_CHUNK) {
      const b = Math.min(endSec, a + PHX_CHUNK - 1);
      const q = `startTime=${(a - 60) * 1000}&endTime=${(b + 60) * 1000}&limit=10000`;
      out.push(...parsePhxRates(await fetchJson<PhxRates>(`${PHX}/v1/funding/${asset}/rates?${q}`), asset));
    }
    return out.filter((s) => s.ts >= startSec && s.ts <= endSec);
  },
  async fetchPredicted(asset) {
    const j = await fetchJson<PhxStats>(`${PHX}/v1/market/${asset}/stats/latest`);
    return makeSample({
      venue: "phoenix",
      asset,
      market: j.symbol,
      ts: nextBoundary(Number(j.timestamp_ms) / 1000, H),
      rateRaw: parseNum(j.current_funding_rate, "phoenix current_funding_rate") / 100,
      intervalSec: H,
      kind: "predicted",
    });
  },
};

// ---------- Hyperliquid ----------
const HL = "https://api.hyperliquid.xyz/info";
interface HlFundingRow {
  coin: string;
  fundingRate: string;
  time: number;
}
type HlPredicted = [string, [string, { fundingRate: string; nextFundingTime: number; fundingIntervalHours: number } | null][]][];
export const hyperliquid: VenueAdapter = {
  venue: "hyperliquid",
  async fetchSettled(asset, startSec, endSec) {
    const out: FundingSample[] = [];
    let cursor = startSec * 1000;
    const endMs = endSec * 1000;
    while (cursor < endMs) {
      const rows = await fetchJson<HlFundingRow[]>(HL, {
        method: "POST",
        body: JSON.stringify({ type: "fundingHistory", coin: asset, startTime: cursor, endTime: endMs }),
      });
      for (const r of rows)
        if (r.coin === asset)
          out.push(
            makeSample({ venue: "hyperliquid", asset, market: asset, ts: snapTs(r.time / 1000, H), rateRaw: parseNum(r.fundingRate, "hl fundingRate"), intervalSec: H, kind: "settled" }),
          );
      if (rows.length < 500) break;
      cursor = rows[rows.length - 1].time + 1;
    }
    return out;
  },
  async fetchPredicted(asset) {
    const data = await cached("hl:predicted", 30_000, () => fetchJson<HlPredicted>(HL, { method: "POST", body: JSON.stringify({ type: "predictedFundings" }) }));
    const hl = data.find(([coin]) => coin === asset)?.[1].find(([v]) => v === "HlPerp")?.[1];
    if (!hl) throw new Error(`hyperliquid: no HlPerp prediction for ${asset}`);
    const intervalSec = (hl.fundingIntervalHours || 1) * H;
    return makeSample({
      venue: "hyperliquid",
      asset,
      market: asset,
      ts: nextBoundary(Date.now() / 1000, intervalSec),
      rateRaw: parseNum(hl.fundingRate, "hl predicted fundingRate"),
      intervalSec,
      kind: "predicted",
    });
  },
};

// ---------- Pacifica ----------
const PAC = "https://api.pacifica.fi/api/v1";
interface PacHistory {
  success: boolean;
  data: { funding_rate: string; created_at: number }[];
  next_cursor?: string | null;
  has_more?: boolean;
}
interface PacPrices {
  success: boolean;
  data: { symbol: string; next_funding: string; timestamp: number }[];
}
export const pacifica: VenueAdapter = {
  venue: "pacifica",
  async fetchSettled(asset, startSec, endSec) {
    const out: FundingSample[] = [];
    const hoursBack = Math.ceil((Date.now() / 1000 - startSec) / H) + 2;
    const limit = Math.min(4000, Math.max(10, hoursBack));
    let cursor: string | null | undefined;
    for (let page = 0; page < 5; page++) {
      const q = `symbol=${asset}&limit=${limit}` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
      const j = await fetchJson<PacHistory>(`${PAC}/funding_rate/history?${q}`);
      if (!j.success) throw new Error("pacifica: history success=false");
      const rows = j.data.map((r) =>
        makeSample({ venue: "pacifica", asset, market: asset, ts: snapTs(r.created_at / 1000, H), rateRaw: parseNum(r.funding_rate, "pacifica funding_rate"), intervalSec: H, kind: "settled" }),
      );
      out.push(...rows);
      const oldest = rows.length ? Math.min(...rows.map((s) => s.ts)) : -Infinity;
      if (!j.has_more || !j.next_cursor || oldest < startSec) break;
      cursor = j.next_cursor;
    }
    return out.filter((s) => s.ts >= startSec && s.ts <= endSec).sort((a, b) => a.ts - b.ts);
  },
  async fetchPredicted(asset) {
    const j = await cached("pac:prices", 30_000, () => fetchJson<PacPrices>(`${PAC}/info/prices`));
    const r = j.data.find((x) => x.symbol === asset);
    if (!r) throw new Error(`pacifica: no price row for ${asset}`);
    return makeSample({
      venue: "pacifica",
      asset,
      market: asset,
      ts: nextBoundary(r.timestamp / 1000, H),
      rateRaw: parseNum(r.next_funding, "pacifica next_funding"),
      intervalSec: H,
      kind: "predicted",
    });
  },
};

export const ADAPTERS: Record<Venue, VenueAdapter> = { phoenix, hyperliquid, pacifica };
