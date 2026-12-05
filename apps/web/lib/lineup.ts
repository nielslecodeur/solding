// COPY of the keeper's deterministic market lineup (packages/keeper/src/config.ts `series` + src/specs.ts).
// The web app regenerates spec ids from it and matches them against on-chain market ids
// (marketId = first 6 bytes of sha256("solding:" + specId), see lib/server/chain.ts). Keep in sync by hand.
import type { Asset, FundingMarketSpec, Venue } from "./types";

const H = 3600;
const DAY = 24 * H;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface Series {
  name: string;
  assets: Asset[];
  strikes: number[];
  hours: number;
  startHoursUtc: number[];
}

/** Markets are on Phoenix funding only; Hyperliquid/Pacifica are shown as comparison. */
export const LINEUP_VENUE: Venue = "phoenix";
export const SERIES: Series[] = [
  { name: "daily", assets: ["SOL", "BTC", "ETH"], strikes: [0.1, 0.1095], hours: 24, startHoursUtc: [17] },
  { name: "6h", assets: ["SOL"], strikes: [0.1095], hours: 6, startHoursUtc: [0, 6, 12, 18] },
];

export interface LineupSpec extends FundingMarketSpec {
  series: string;
  /** pm-AMM endTs: trading closes when the averaging window opens. */
  endTs: number;
}

export const isoMin = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 16) + "Z";
export const pctStr = (strike: number) => String(+(strike * 100).toFixed(4)); // 0.1095 -> "10.95"

export function specId(asset: Asset, venue: Venue, strike: number, windowStart: number, hours: number): string {
  return `${asset}-${venue}-gt${pctStr(strike)}-${isoMin(windowStart).replace(/[-:]/g, "")}-${hours}h`;
}

export function questionFor(asset: Asset, venue: Venue, strike: number, windowStart: number, hours: number): string {
  const d = new Date(windowStart * 1000);
  const v = venue[0].toUpperCase() + venue.slice(1);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  return `${v} ${asset} funding >${pctStr(strike)}% APR? ${hours}h TWAP from ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${hh}:00 UTC`;
}

export function makeSpec(s: Series, asset: Asset, strike: number, windowStart: number, venue: Venue = LINEUP_VENUE): LineupSpec {
  const windowEnd = windowStart + s.hours * H;
  return {
    id: specId(asset, venue, strike, windowStart, s.hours),
    venue,
    asset,
    strikeApr: strike,
    windowStart,
    windowEnd,
    question: questionFor(asset, venue, strike, windowStart, s.hours),
    series: s.name,
    endTs: windowStart,
  };
}

/** All lineup specs whose window starts in [fromSec, toSec]. */
export function specsBetween(fromSec: number, toSec: number): LineupSpec[] {
  const out: LineupSpec[] = [];
  for (const s of SERIES)
    for (let day = Math.floor(fromSec / DAY) * DAY; day <= toSec; day += DAY)
      for (const h of s.startHoursUtc) {
        const ws = day + h * H;
        if (ws < fromSec || ws > toSec) continue;
        for (const asset of s.assets) for (const k of s.strikes) out.push(makeSpec(s, asset, k, ws));
      }
  return out.sort((a, b) => a.windowStart - b.windowStart || a.id.localeCompare(b.id));
}

/** Rebuild a spec from its id. The strike comes from the lineup (exact double 0.1095, not 10.95 / 100). */
export function specFromId(id: string): LineupSpec | null {
  const m = /^(TEST-)?(SOL|BTC|ETH)-(phoenix|pacifica|hyperliquid)-gt([\d.]+)-(\d{8}T\d{4}Z)-(\d+)h$/.exec(id);
  if (!m) return null;
  const test = !!m[1];
  const hours = Number(m[6]);
  const t = m[5];
  const ws = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(9, 11), +t.slice(11, 13)) / 1000;
  if (test) {
    // Self-test markets: any length; strike taken from the lineup when it matches (exact double), else parsed.
    const strike = SERIES.flatMap((x) => x.strikes).find((k) => pctStr(k) === m[4]) ?? Number(m[4]) / 100;
    const spec = makeSpec({ name: "test", assets: [], strikes: [], hours, startHoursUtc: [] }, m[2] as Asset, strike, ws, m[3] as Venue);
    return { ...spec, id };
  }
  const s = SERIES.find((x) => x.hours === hours);
  if (!s) return null;
  // Take the strike from the lineup (exact double, e.g. 0.1095), never from 10.95 / 100 = 0.10949999999999999:
  // a TWAP pinned at the 10.95 % baseline must compare equal to the strike (and resolve NO).
  const strike = s.strikes.find((k) => pctStr(k) === m[4]);
  if (strike === undefined) return null;
  const spec = makeSpec(s, m[2] as Asset, strike, ws, m[3] as Venue);
  return spec.id === id ? spec : null;
}

/**
 * Fallback when a market is not in the generated range: parse the on-chain name
 * ("Phoenix SOL funding >10.95% APR? 24h TWAP from Dec 6 17:00 UTC") with windowStart = endTs.
 * Also recognizes the keeper's self-test markets ("TEST SOL Phoenix funding >10.95% APR? 1h TWAP 5/12 16:00Z",
 * id "TEST-SOL-phoenix-gt10.95-20261205T1600Z-1h"), see packages/keeper/src/tick.ts.
 */
export function specFromName(name: string, endTs: number): LineupSpec | null {
  const m = /^(Phoenix|Pacifica|Hyperliquid) (SOL|BTC|ETH) funding >([\d.]+)% APR\? (\d+)h TWAP from /.exec(name);
  if (m) {
    const id = `${m[2]}-${m[1].toLowerCase()}-gt${m[3]}-${isoMin(endTs).replace(/[-:]/g, "")}-${m[4]}h`;
    return specFromId(id);
  }
  const t = /^TEST (SOL|BTC|ETH) (Phoenix|Pacifica|Hyperliquid) funding >([\d.]+)% APR\? (\d+)h TWAP /.exec(name);
  if (t) return specFromId(`TEST-${t[1]}-${t[2].toLowerCase()}-gt${t[3]}-${isoMin(endTs).replace(/[-:]/g, "")}-${t[4]}h`);
  return null;
}

export const isTestSpec = (id: string) => id.startsWith("TEST-");
