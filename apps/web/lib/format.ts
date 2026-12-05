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

/** Compact title: "SOL funding on Phoenix > 10% APR". */
export const marketTitle = (s: FundingMarketSpec) => `${s.asset} funding on ${VENUE_LABEL[s.venue]} > ${strikePct(s.strikeApr)} APR`;

/** Strike as a percent with up to 2 decimals: 0.1 -> "10%", 0.1095 -> "10.95%". */
export const strikePct = (k: number) => `${+(k * 100).toFixed(2)}%`;
