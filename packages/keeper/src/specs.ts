// Deterministic market specs from the lineup in config.ts.

import type { Asset, FundingMarketSpec, Venue } from "../../core/types.ts";
import { CONFIG, type Series } from "./config.ts";

const H = 3600;
const DAY = 24 * H;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface PlannedSpec extends FundingMarketSpec {
  series: string;
  /** pm-AMM endTs: trading closes when the window opens. */
  endTs: number;
  /** Earliest time the keeper creates the market. */
  createFrom: number;
  /** Latest time the keeper still creates it (keeps at least minTradingSec of trading). */
  createUntil: number;
  /** Earliest time the keeper resolves it. */
  resolveFrom: number;
}

export const isoMin = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 16) + "Z"; // 2026-12-06T17:00Z
export const pctStr = (strike: number) => String(+(strike * 100).toFixed(4)); // 0.1095 -> "10.95"

/** e.g. SOL-phoenix-gt10.95-20261206T1700Z-24h (same scheme as packages/funding `resolve`). */
export function specId(asset: Asset, venue: Venue, strike: number, windowStart: number, hours: number): string {
  return `${asset}-${venue}-gt${pctStr(strike)}-${isoMin(windowStart).replace(/[-:]/g, "")}-${hours}h`;
}

/** On-chain market name, <= 64 bytes: "Phoenix SOL funding >10.95% APR? 24h TWAP from Dec 6 17:00 UTC". */
export function questionFor(asset: Asset, venue: Venue, strike: number, windowStart: number, hours: number): string {
  const d = new Date(windowStart * 1000);
  const v = venue[0].toUpperCase() + venue.slice(1);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const q = `${v} ${asset} funding >${pctStr(strike)}% APR? ${hours}h TWAP from ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${hh}:00 UTC`;
  if (Buffer.byteLength(q) > 64) throw new Error(`question over 64 bytes: ${q}`);
  return q;
}

export function makeSpec(s: Series, asset: Asset, strike: number, windowStart: number): PlannedSpec {
  const windowEnd = windowStart + s.hours * H;
  return {
    id: specId(asset, CONFIG.venue, strike, windowStart, s.hours),
    venue: CONFIG.venue,
    asset,
    strikeApr: strike,
    windowStart,
    windowEnd,
    question: questionFor(asset, CONFIG.venue, strike, windowStart, s.hours),
    series: s.name,
    endTs: windowStart,
    createFrom: windowStart - s.leadSec,
    createUntil: windowStart - s.minTradingSec,
    resolveFrom: windowEnd + CONFIG.resolveDelaySec,
  };
}

/** All specs of the lineup whose window starts in [fromSec, toSec]. Sorted by windowStart, then id. */
export function specsBetween(fromSec: number, toSec: number): PlannedSpec[] {
  const out: PlannedSpec[] = [];
  for (const s of CONFIG.series) {
    for (let day = Math.floor(fromSec / DAY) * DAY; day <= toSec; day += DAY) {
      for (const h of s.startHoursUtc) {
        const ws = day + h * H;
        if (ws < fromSec || ws > toSec) continue;
        for (const asset of s.assets) for (const k of s.strikes) out.push(makeSpec(s, asset, k, ws));
      }
    }
  }
  return out.sort((a, b) => a.windowStart - b.windowStart || a.id.localeCompare(b.id));
}

/** Rebuild a spec from its id (used for registry entries). Returns null for ids not of this lineup. */
export function specFromId(id: string): PlannedSpec | null {
  const m = /^(SOL|BTC|ETH)-(phoenix|pacifica|hyperliquid)-gt([\d.]+)-(\d{8}T\d{4}Z)-(\d+)h$/.exec(id);
  if (!m) return null;
  const s = CONFIG.series.find((x) => x.hours === Number(m[5]));
  if (!s) return null;
  const t = m[4];
  const ws = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(9, 11), +t.slice(11, 13)) / 1000;
  // Take the strike from the config (exact double, e.g. 0.1095), never from 10.95 / 100 = 0.10949999999999999:
  // a TWAP pinned at the 10.95 % baseline must compare equal to the strike (and resolve NO).
  const strike = s.strikes.find((k) => pctStr(k) === m[3]);
  if (strike === undefined) return null;
  const spec = makeSpec(s, m[1] as Asset, strike, ws);
  return spec.id === id ? spec : null;
}
