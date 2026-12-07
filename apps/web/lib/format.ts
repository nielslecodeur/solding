import type { FundingMarketSpec } from "./types";
import { VENUE_LABEL } from "./constants";

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
export const signedPct = (x: number, digits = 1) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;
export const prob = (p: number) => `${Math.round(p * 100)}%`;
export const cents = (p: number) => `${(p * 100).toFixed(1)}¢`;

export function usd(x: number, digits = 0): string {
  // Round first and drop the sign of zero: -0.001 prints "$0.00", never "-$0.00".
  const v = Math.round(x * 10 ** digits) / 10 ** digits || 0;
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function compactUsd(x: number): string {
  if (x >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(1)}k`;
  return `$${x.toFixed(0)}`;
}

export function duration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 6, 17:00 UTC" — deterministic (no locale/timezone drift between server and client). */
export function utc(ts: number, withZone = true): string {
  const d = new Date(ts * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm}${withZone ? " UTC" : ""}`;
}

export const shortHash = (h: string, n = 6) => (h.length > 2 * n + 1 ? `${h.slice(0, n)}…${h.slice(-n)}` : h);

/** Page/meta title, in the trader's language: "SOL-PERP funding > 10.95% APR · 24h". Same as tickerTitle(). */
export const marketTitle = (s: FundingMarketSpec) => tickerTitle(s);

/** Strike as a percent with up to 2 decimals: 0.1 -> "10%", 0.1095 -> "10.95%". */
export const strikePct = (k: number) => `${+(k * 100).toFixed(2)}%`;

// ---------------------------------------------------------------------------------------------------------------
// Copy helpers (docs/UX_COPY.md). Perps-native first ("SOL-PERP funding > 10.95% APR"), plain gloss second.
// The exact rule stays one click away (ruleText).
// ---------------------------------------------------------------------------------------------------------------

/** Where Phoenix funding usually sits when markets are calm (it can dip below). UI name: "the Phoenix baseline". */
export const NORMAL_APR = 0.1095;
/** Alias with the UI name. */
export const BASELINE_APR = NORMAL_APR;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** True for the 10.95 % strike (the Phoenix baseline). Prefer this over comparing strikeName() strings. */
export const isBaseline = (k: number) => near(k, NORMAL_APR);

/** Perp ticker: "SOL" -> "SOL-PERP". */
export const perp = (asset: string) => `${asset}-PERP`;

/** Window length in hours: 24, 6. */
export const windowHours = (s: FundingMarketSpec) => Math.round((s.windowEnd - s.windowStart) / 3600);

/** Perps-native rate: 0.1102 -> "11.02% APR". */
export const apr = (x: number, digits = 2) => `${(x * 100).toFixed(digits)}% APR`;

/**
 * A rate shown next to the strike it is compared with: 2 decimals, 3 within 0.01 point of the strike (like /proofs),
 * 4 if 3 still print the strike, so "10.951% vs 10.95%" never reads as "10.95% vs 10.95% — YES". 0.10951 -> "10.951%".
 */
export function pctVs(x: number, strike: number): string {
  const gap = Math.abs(x - strike) * 100; // percentage points
  if (gap >= 0.01 - 1e-9) return `${(x * 100).toFixed(2)}%`;
  const three = (x * 100).toFixed(3);
  // Still prints as the strike but is not equal to it: one more decimal shows which side it is on.
  return `${gap > 1e-9 && three === (strike * 100).toFixed(3) ? (x * 100).toFixed(4) : three}%`;
}

/** Strike, perps-native: 0.1095 -> "10.95% APR", 0.1 -> "10% APR". */
export const strikeApr = (k: number) => `${strikePct(k)} APR`;

/** Funding as a yearly rate for small print: 0.1102 -> "11.02 %/yr". (Legacy; new copy uses apr().) */
export const aprPct = (x: number, digits = 2) => `${(x * 100).toFixed(digits)} %/yr`;

/** Strike as a yearly rate for copy: 0.1095 -> "10.95 %/yr", 0.1 -> "10 %/yr". (Legacy; new copy uses strikeApr().) */
export const strikeYr = (k: number) => `${+(k * 100).toFixed(2)} %/yr`;

/**
 * Primary market label, in the trader's language:
 *   "SOL-PERP funding > 10.95% APR · 24h"   (withWindow = false: "SOL-PERP funding > 10.95% APR")
 * The venue (Phoenix) is shown next to it, not inside it.
 */
export function tickerTitle(s: FundingMarketSpec, withWindow = true): string {
  return `${perp(s.asset)} funding > ${strikeApr(s.strikeApr)}${withWindow ? ` · ${windowHours(s)}h` : ""}`;
}

/** Ticker header for cards: "SOL-PERP · PHOENIX · 24H". */
export const tickerTag = (s: FundingMarketSpec) => `${perp(s.asset)} · ${VENUE_LABEL[s.venue]} · ${windowHours(s)}h`.toUpperCase();

/** Plain name of a strike: "the Phoenix baseline", "just under the baseline", or null for any other strike. */
export function strikeName(k: number): string | null {
  if (near(k, NORMAL_APR)) return "the Phoenix baseline";
  if (near(k, 0.1)) return "just under the baseline";
  return null;
}

/** "the 10.95% Phoenix baseline" / "the 10% line (just under the baseline)" / "the 12% line". */
export function strikeLine(k: number): string {
  if (near(k, NORMAL_APR)) return `the ${strikePct(k)} Phoenix baseline`;
  if (near(k, 0.1)) return `the ${strikePct(k)} line (just under the baseline)`;
  return `the ${strikePct(k)} line`;
}

/** "24 hours" / "6 hours". */
export const windowWords = (s: FundingMarketSpec) => {
  const h = windowHours(s);
  return `${h} hour${h === 1 ? "" : "s"}`;
};

/**
 * Short plain subtitle under the ticker title (no asset, no window: the ticker carries them):
 *   10.95 %: "Will longs pay more than the 10.95% baseline?"
 *   10 %   : "Will funding hold above 10% APR, just under the baseline?"
 *   other  : "Will funding average above 12% APR?"
 */
export function plainShort(s: FundingMarketSpec): string {
  if (near(s.strikeApr, NORMAL_APR)) return `Will longs pay more than the ${strikePct(s.strikeApr)} baseline?`;
  if (near(s.strikeApr, 0.1)) return `Will funding hold above ${strikeApr(s.strikeApr)}, just under the baseline?`;
  return `Will funding average above ${strikeApr(s.strikeApr)}?`;
}

/**
 * Full plain question, standalone (share cards, page titles), no clock time (times are rendered separately):
 *   10.95 %: "Will SOL-PERP longs pay more than the 10.95% Phoenix baseline over these 24 hours?"
 *   10 %   : "Will SOL-PERP funding hold above 10% APR (just under the baseline) over these 6 hours?"
 *   other  : "Will SOL-PERP funding average above 12% APR over these 24 hours?"
 */
export function plainQuestion(s: FundingMarketSpec): string {
  const w = windowWords(s);
  const p = perp(s.asset);
  if (near(s.strikeApr, NORMAL_APR)) return `Will ${p} longs pay more than the ${strikePct(s.strikeApr)} Phoenix baseline over these ${w}?`;
  if (near(s.strikeApr, 0.1)) return `Will ${p} funding hold above ${strikeApr(s.strikeApr)} (just under the baseline) over these ${w}?`;
  return `Will ${p} funding average above ${strikeApr(s.strikeApr)} over these ${w}?`;
}

/** What each side protects, for YES/NO tiles and buttons. YES pays when funding runs high (longs' pain), NO when it doesn't. */
export const SIDE_HEDGE = { yes: "hedges longs", no: "hedges shorts & carry" } as const;

/** One line under the question: what YES and NO mean, in words. */
export function plainYesNo(s: FundingMarketSpec): { yes: string; no: string } {
  const k = strikeApr(s.strikeApr);
  if (near(s.strikeApr, 0.1))
    return { yes: `YES if the average stays above ${k} (baseline: 10.95% APR)`, no: `NO if funding dips and averages ${k} or less` };
  return { yes: `YES if the ${windowHours(s)}-hour average is above ${k}`, no: `NO if it averages ${k} or less` };
}

/** Exact technical rule (for the collapsed "Details / exact rule" block). Never shown as a headline. */
export function ruleText(s: FundingMarketSpec): string {
  return `YES if the time-weighted average (TWAP) of ${VENUE_LABEL[s.venue]} ${s.asset}-PERP settled hourly funding, annualized (hourly rate × 8,760), over [${utc(s.windowStart)}, ${utc(s.windowEnd)}) is strictly greater than ${strikePct(s.strikeApr)} APR. Otherwise NO. Under 80 % of hourly prints available: NO.`;
}

/** Exact compact title for tooltips / Details: "SOL-PERP funding on Phoenix > 10.95% APR · 24h TWAP". */
export const technicalTitle = (s: FundingMarketSpec) =>
  `${perp(s.asset)} funding on ${VENUE_LABEL[s.venue]} > ${strikePct(s.strikeApr)} APR · ${windowHours(s)}h TWAP`;

/**
 * Net funding a perp position gets over `hours` at a funding rate (APR fraction, positive = longs pay shorts).
 * Sign convention of the hedge payoff table: + earned, − paid. A long EARNS when funding is negative.
 */
export function netFunding(pos: "long" | "short", aprFraction: number, notionalUsd: number, hours: number): number {
  return (pos === "long" ? -1 : 1) * notionalUsd * aprFraction * (hours / 8760);
}

/** "pay" / "earn" for a signed net funding amount (+ earned, − paid); null when it rounds to $0.00. */
export function fundingVerb(net: number): "pay" | "earn" | null {
  if (Math.abs(net) < 0.005) return null;
  return net < 0 ? "pay" : "earn";
}

/** Time span in words: "2 days 3 h", "7 h", "3 h 20 min", "45 min", "less than a minute". */
export function inWords(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} day${d === 1 ? "" : "s"}${h ? ` ${h} h` : ""}`;
  if (h >= 6) return `${h} h`;
  if (h > 0) return `${h} h${m ? ` ${m} min` : ""}`;
  if (m > 0) return `${m} min`;
  return "less than a minute";
}

/** Funding mood for the gauge. calm = below the baseline, normal = at the Phoenix baseline (10.90–11.00 %), hot = above. */
export type FundingLevel = "calm" | "normal" | "hot";
export const NORMAL_BAND: [number, number] = [0.109, 0.11];
export function fundingLevel(apr: number): FundingLevel {
  if (apr < NORMAL_BAND[0]) return "calm";
  if (apr <= NORMAL_BAND[1]) return "normal";
  return "hot";
}

/**
 * Local clock time for the browser's timezone: "today 18:00", "tomorrow 06:00", "Tue 18:00", "Dec 14, 18:00".
 * Client-only (depends on the timezone): render it through <LocalTime>, which falls back to utc() on the server.
 */
export function localTime(ts: number, now = Date.now() / 1000): string {
  const d = new Date(ts * 1000);
  const n = new Date(now * 1000);
  const hm = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 86400000);
  if (diff === 0) return `today ${hm}`;
  if (diff === 1) return `tomorrow ${hm}`;
  if (diff === -1) return `yesterday ${hm}`;
  if (diff > 1 && diff < 7) return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${hm}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${hm}`;
}
