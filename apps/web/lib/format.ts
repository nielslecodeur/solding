import type { FundingMarketSpec } from "./types";
import { VENUE_LABEL } from "./constants";

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
export const signedPct = (x: number, digits = 1) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;
export const prob = (p: number) => `${Math.round(p * 100)}%`;
export const cents = (p: number) => `${(p * 100).toFixed(1)}¢`;

export function usd(x: number, digits = 0): string {
  return x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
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

/** Compact plain title: "SOL funding above normal · 24h", "SOL funding stays normal · 6h". Exact rule: ruleText(). */
export const marketTitle = (s: FundingMarketSpec) => {
  const h = `${Math.round((s.windowEnd - s.windowStart) / 3600)}h`;
  const what = Math.abs(s.strikeApr - 0.1095) < 1e-9 ? "above normal" : Math.abs(s.strikeApr - 0.1) < 1e-9 ? "stays normal" : `above ${strikeYr(s.strikeApr)}`;
  return `${s.asset} funding ${what} · ${h}`;
};

/** Strike as a percent with up to 2 decimals: 0.1 -> "10%", 0.1095 -> "10.95%". */
export const strikePct = (k: number) => `${+(k * 100).toFixed(2)}%`;

// ---------------------------------------------------------------------------------------------------------------
// Plain-language helpers (docs/UX_COPY.md). Headlines use words; the exact rule stays one click away (ruleText).
// ---------------------------------------------------------------------------------------------------------------

/** Phoenix's funding floor: where funding sits when the market is calm. UI name: "the normal level". */
export const NORMAL_APR = 0.1095;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** Funding as a yearly rate for small print: 0.1102 -> "11.02 %/yr". */
export const aprPct = (x: number, digits = 2) => `${(x * 100).toFixed(digits)} %/yr`;

/** Strike as a yearly rate for copy: 0.1095 -> "10.95 %/yr", 0.1 -> "10 %/yr". */
export const strikeYr = (k: number) => `${+(k * 100).toFixed(2)} %/yr`;

/** Plain name of a strike: "the normal level", "just below normal", or null for any other strike. */
export function strikeName(k: number): string | null {
  if (near(k, NORMAL_APR)) return "the normal level";
  if (near(k, 0.1)) return "just below normal";
  return null;
}

/** "the 10.95 % normal level" / "the 10 % line (just below normal)" / "the 12 % line". */
export function strikeLine(k: number): string {
  if (near(k, NORMAL_APR)) return `the ${+(k * 100).toFixed(2)} % normal level`;
  if (near(k, 0.1)) return `the ${+(k * 100).toFixed(2)} % line (just below normal)`;
  return `the ${+(k * 100).toFixed(2)} % line`;
}

/** "24 hours" / "6 hours". */
export const windowWords = (s: FundingMarketSpec) => {
  const h = Math.round((s.windowEnd - s.windowStart) / 3600);
  return `${h} hour${h === 1 ? "" : "s"}`;
};

/**
 * Plain question, no jargon and no clock time (times are rendered separately, in the user's local time):
 *   10.95 %: "Will SOL traders pay more than the normal funding over these 24 hours?"
 *   10 %   : "Will SOL funding stay at its normal level over these 6 hours?"
 *   other  : "Will SOL funding average above 12 %/yr over these 24 hours?"
 */
export function plainQuestion(s: FundingMarketSpec): string {
  const w = windowWords(s);
  if (near(s.strikeApr, NORMAL_APR)) return `Will ${s.asset} traders pay more than the normal funding over these ${w}?`;
  if (near(s.strikeApr, 0.1)) return `Will ${s.asset} funding stay at its normal level over these ${w}?`;
  return `Will ${s.asset} funding average above ${strikeYr(s.strikeApr)} over these ${w}?`;
}

/** One line under the question: what YES and NO mean, in words. */
export function plainYesNo(s: FundingMarketSpec): { yes: string; no: string } {
  const k = strikeYr(s.strikeApr);
  if (near(s.strikeApr, 0.1))
    return { yes: `YES if the average stays above ${k} (normal is 10.95 %)`, no: `NO if funding dips and averages ${k} or less` };
  return { yes: `YES if the ${Math.round((s.windowEnd - s.windowStart) / 3600)}-hour average is above ${k}`, no: `NO if it averages ${k} or less` };
}

/** Exact technical rule (for the collapsed "Details / exact rule" block). Never shown as a headline. */
export function ruleText(s: FundingMarketSpec): string {
  return `YES if the time-weighted average (TWAP) of ${VENUE_LABEL[s.venue]} ${s.asset}-PERP settled hourly funding, annualized (hourly rate × 8,760), over [${utc(s.windowStart)}, ${utc(s.windowEnd)}) is strictly greater than ${strikePct(s.strikeApr)} APR. Otherwise NO. Under 80 % of hourly prints available: NO.`;
}

/** Old compact technical title, kept for the Details block: "SOL funding on Phoenix > 10.95% APR · 24h TWAP". */
export const technicalTitle = (s: FundingMarketSpec) =>
  `${s.asset} funding on ${VENUE_LABEL[s.venue]} > ${strikePct(s.strikeApr)} APR · ${Math.round((s.windowEnd - s.windowStart) / 3600)}h TWAP`;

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

/** Funding mood for headlines and the gauge. calm = below normal, normal = at Phoenix's floor (10.90–11.00 %), hot = above. */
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
  const hm = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 86400000);
  if (diff === 0) return `today ${hm}`;
  if (diff === 1) return `tomorrow ${hm}`;
  if (diff === -1) return `yesterday ${hm}`;
  if (diff > 1 && diff < 7) return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${hm}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${hm}`;
}
