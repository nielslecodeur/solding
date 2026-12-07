// "I called it" share card parameters (server: OG image route + share page). The numbers come from the URL (the
// player's own claim, play money); the market comes from the spec id, so the question text is always ours.
import type { Metadata } from "next";
import type { MarketView } from "./data";
import { apr, inWords, pctVs, plainQuestion } from "./format";
import { specFromId, isTestSpec, type LineupSpec } from "./lineup";
import type { Side } from "./positions";
import type { FundingMarketSpec } from "./types";

export interface ShareParams {
  spec: LineupSpec;
  side: Side;
  paid: number;
  got: number;
}

/** Sanity bounds for the amounts in a share link (play money: the faucet hands out $1,000 at a time). */
export const SHARE_MAX_PAID = 1_000_000;
/** A share pays at most $1 and never costs less than a fraction of a cent: collected / paid stays well under this. */
export const SHARE_MAX_MULTIPLE = 1_000;

const num = (v: string | null | undefined) => {
  if (v == null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/**
 * Share link -> params, or null when the link is broken or implausible: unknown / hidden market, side not YES/NO,
 * paid not in (0, SHARE_MAX_PAID], collected not in [0, paid × SHARE_MAX_MULTIPLE]. Whether the call actually won is
 * checked against the chain by shareVerdict().
 */
export function parseShare(get: (k: string) => string | null | undefined): ShareParams | null {
  const id = get("m");
  const spec = id ? specFromId(id) : null;
  const side = get("side");
  const paid = num(get("paid"));
  const got = num(get("got"));
  if (!spec || (isTestSpec(spec.id) && process.env.SHOW_TEST_MARKETS !== "1")) return null;
  if ((side !== "YES" && side !== "NO") || paid === null || got === null) return null;
  if (!(paid > 0) || paid > SHARE_MAX_PAID || got < 0 || got > paid * SHARE_MAX_MULTIPLE) return null;
  return { spec, side, paid, got };
}

/**
 * "called" = the market settled on the shared side: the card may say "I called it" and show what was collected.
 * "neutral" = anything else (settled the other way, not settled yet, or the chain could not be read): the card only
 * shows the call itself, never a win. `view` null/undefined = unknown (RPC timeout): neutral, cache it briefly.
 */
export type ShareVerdict = "called" | "neutral";
export function shareVerdict(p: Pick<ShareParams, "side">, view: Pick<PreviewView, "status" | "resolution"> | null | undefined): ShareVerdict {
  if (view?.status !== "resolved" || !view.resolution) return "neutral";
  return view.resolution.outcome === p.side ? "called" : "neutral";
}

export function ogQuery(p: ShareParams): string {
  return new URLSearchParams({ m: p.spec.id, side: p.side, paid: p.paid.toFixed(2), got: p.got.toFixed(2) }).toString();
}

// ---------- link previews (Open Graph / Twitter cards) ----------
// Pure copy helpers: the market card (app/market/[id]/opengraph-image.tsx), the market page's generateMetadata and
// the per-page metadata all build their text here, so the unfurl text and the picture always agree.

/** Canonical site origin for absolute OG/Twitter URLs (root layout metadataBase). Env-overridable per deployment. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://solding.vercel.app").replace(/\/+$/, "");
export const SITE_HOST = SITE_URL.replace(/^https?:\/\//, "");

/**
 * Social metadata for one page. Next replaces `openGraph` / `twitter` wholesale per segment (no deep merge with the
 * layout), so every page goes through this helper to keep siteName, type and the large card.
 * Images are left out on purpose: the segment's opengraph-image file fills og:image and twitter:image.
 */
export function socialMeta(m: { title: string; description: string; path?: string; images?: { url: string; width: number; height: number; alt?: string }[] }): Metadata {
  const img = m.images ? { images: m.images } : {};
  const url = m.path ? { url: m.path } : {};
  return {
    openGraph: { type: "website", siteName: "Solding", locale: "en_US", ...url, title: m.title, description: m.description, ...img },
    twitter: { card: "summary_large_image", title: m.title, description: m.description, ...img },
  };
}

/** Market fields a preview needs (subset of MarketView, so callers can pass one as is). */
export type PreviewView = Pick<MarketView, "status" | "yesPrice" | "tradingEndsAt" | "resolution">;

/** YES price in whole cents, 0..100. */
export const yesCents = (p: number) => Math.min(100, Math.max(0, Math.round(p * 100)));

export type PreviewPhase = "open" | "running" | "pending" | "settled";

/** Where the market is, from the on-chain view when known, else from the spec's clock. */
export function previewPhase(spec: FundingMarketSpec, view: PreviewView | null, now: number): PreviewPhase {
  if (view?.status === "resolved" && view.resolution) return "settled";
  const closesAt = view?.tradingEndsAt ?? spec.windowStart;
  if (now < closesAt) return "open";
  return now < spec.windowEnd ? "running" : "pending";
}

/** Short status for the card's pill: "Open · closes in 5 h", "Window running · result in 7 h", "Settled". */
export function previewStatus(spec: FundingMarketSpec, view: PreviewView | null, now: number): string {
  switch (previewPhase(spec, view, now)) {
    case "open":
      return `Open · closes in ${inWords((view?.tradingEndsAt ?? spec.windowStart) - now)}`;
    case "running":
      return `Window running · result in ${inWords(spec.windowEnd - now)}`;
    case "pending":
      return "Result coming";
    case "settled":
      return "Settled";
  }
}

/**
 * "Settled NO — funding averaged 10.95% APR." (docs/UX_COPY.md), or the 80 % coverage rule. With the strike, a
 * result right at it gets more decimals ("10.949% APR"), so it never reads as "averaged the strike, settled YES".
 */
export function settledLine(view: PreviewView, strike?: number): string {
  const r = view.resolution!;
  if (r.insufficientData) return "Settled NO — under 80% of the hourly funding prints were available.";
  const avg = strike === undefined ? apr(r.twapApr) : `${pctVs(r.twapApr, strike)} APR`;
  return `Settled ${r.outcome === "YES" ? "YES" : "NO"} — funding averaged ${avg}.`;
}

/**
 * Link-preview description: the standalone question, then the live price + time left, or the result.
 *   "Will SOL-PERP longs pay more than the 10.95% Phoenix baseline over these 24 hours? YES 38¢ · NO 62¢, trading
 *    closes in 5 h. Play money on Solana devnet."
 */
export function marketDescription(spec: FundingMarketSpec, view: PreviewView | null, now: number): string {
  const q = plainQuestion(spec);
  const tail = "Play money on Solana devnet.";
  const phase = previewPhase(spec, view, now);
  if (phase === "settled") return `${q} ${settledLine(view!, spec.strikeApr)} ${tail}`;
  const odds = view ? `YES ${yesCents(view.yesPrice)}¢ · NO ${100 - yesCents(view.yesPrice)}¢` : null;
  if (phase === "open") return `${q} ${odds ? `${odds}, trading` : "Trading"} closes in ${inWords((view?.tradingEndsAt ?? spec.windowStart) - now)}. ${tail}`;
  if (phase === "running") return `${q} ${odds ? `Last odds ${odds}. ` : ""}Window running, result in ${inWords(spec.windowEnd - now)}. ${tail}`;
  return `${q} ${odds ? `Last odds ${odds}. ` : ""}Window over, result coming. ${tail}`;
}

/** Home page link-preview description (also the site default). */
export const HOME_DESCRIPTION =
  "Funding moves. Your PnL shouldn't. On Phoenix, longs pay shorts every hour: lock the next 6 or 24 hours of SOL-PERP, BTC-PERP or ETH-PERP funding with one YES or NO. Solana devnet, play money.";
