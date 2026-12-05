// MOCK DataSource. Deterministic: funding is a pure function of (venue, asset, hour), so every request,
// page and hash agree. Markets are laid out relative to "now" so the demo always has open + resolved ones.
import { createHash } from "node:crypto";
import type { DataSource, LatestRate, MarketFilter, MarketView, ResolutionView } from "./data";
import type { Asset, FundingMarketSpec, FundingSample, Venue } from "./types";
import { ASSETS, VENUES, VENUE_LABEL } from "./constants";
import { modelYesProb } from "./pricing";
import { canonicalSamplesJson } from "./canonical";
import { matchesFilter } from "./filter";

const HOUR = 3600;
const nowSec = () => Math.floor(Date.now() / 1000);

// ---------- deterministic noise ----------
function hash01(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// ---------- funding model ----------
const BASE: Record<Asset, Record<Venue, number>> = {
  SOL: { hyperliquid: 0.11, pacifica: 0.09, phoenix: 0.135 },
  BTC: { hyperliquid: 0.08, pacifica: 0.065, phoenix: 0.095 },
  ETH: { hyperliquid: 0.1, pacifica: 0.08, phoenix: 0.115 },
};
const AMP: Record<Asset, number> = { SOL: 0.1, BTC: 0.05, ETH: 0.07 };
const VENUE_VOL: Record<Venue, number> = { hyperliquid: 1, pacifica: 1.15, phoenix: 1.35 };
const SYMBOL: Record<Venue, (a: Asset) => string> = {
  hyperliquid: (a) => a,
  pacifica: (a) => a,
  phoenix: (a) => `${a}-PERP`,
};

function aprAt(venue: Venue, asset: Asset, hourTs: number): number {
  const h = hourTs / HOUR;
  const k = VENUE_VOL[venue] * AMP[asset];
  const ph = hash01("phase", venue, asset) * Math.PI * 2;
  const regime = Math.sin((2 * Math.PI * h) / 83 + ph); // ~3.5-day swings
  const intraday = Math.sin((2 * Math.PI * h) / 24 + ph * 1.7); // daily cycle
  const noise = hash01("n", venue, asset, h) - 0.5;
  const shared = hash01("shock", asset, Math.floor(h / 6)) - 0.5; // cross-venue 6h shocks
  return BASE[asset][venue] + k * regime + 0.35 * k * intraday + 0.6 * k * noise + 0.8 * k * shared;
}

function sampleAt(venue: Venue, asset: Asset, hourTs: number, kind: FundingSample["kind"]): FundingSample {
  const rateHourly = Math.round((aprAt(venue, asset, hourTs) / 8760) * 1e9) / 1e9; // published precision
  return {
    venue,
    asset,
    market: SYMBOL[venue](asset),
    ts: hourTs,
    rateRaw: rateHourly, // all three venues settle hourly
    intervalSec: HOUR,
    rateHourly,
    apr: rateHourly * 24 * 365,
    kind,
  };
}

/** Pacifica occasionally misses an hourly print, to exercise the "missing data" rule. */
const isGap = (venue: Venue, asset: Asset, hourTs: number) =>
  venue === "pacifica" && hash01("gap", asset, hourTs) < 0.03;

function settledSeries(venue: Venue, asset: Asset, fromTs: number, toTs: number): FundingSample[] {
  const lastSettled = Math.floor(nowSec() / HOUR) * HOUR - HOUR; // last fully settled hour
  const out: FundingSample[] = [];
  for (let t = Math.ceil(fromTs / HOUR) * HOUR; t < toTs && t <= lastSettled; t += HOUR) {
    if (!isGap(venue, asset, t)) out.push(sampleAt(venue, asset, t, "settled"));
  }
  return out;
}

function currentSample(venue: Venue, asset: Asset): FundingSample {
  return sampleAt(venue, asset, Math.floor(nowSec() / HOUR) * HOUR, "predicted");
}

// ---------- market layout ----------
const DAY_ANCHOR_UTC_HOUR = 17; // 24h windows run 17:00 → 17:00 UTC (18:00 Paris)

function windowStartFor(hours: number, t: number, offset: number): number {
  if (hours === 24) {
    const anchor = Math.floor((t - DAY_ANCHOR_UTC_HOUR * HOUR) / 86400) * 86400 + DAY_ANCHOR_UTC_HOUR * HOUR;
    return anchor + offset * 86400;
  }
  return Math.floor(t / (hours * HOUR)) * hours * HOUR + offset * hours * HOUR;
}

function marketId(venue: Venue, asset: Asset, strike: number, start: number, hours: number): string {
  const iso = new Date(start * 1000).toISOString(); // 2026-12-06T17:00:00.000Z
  const stamp = iso.slice(0, 13).replace(/-/g, "") + iso.slice(14, 16) + "Z"; // 20261206T1700Z
  return `${asset}-${venue}-gt${Math.round(strike * 100)}-${stamp}-${hours}h`;
}

function spec(venue: Venue, asset: Asset, strike: number, start: number, hours: number): FundingMarketSpec {
  const end = start + hours * HOUR;
  const endD = new Date(end * 1000);
  const endLabel = `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][endD.getUTCMonth()]} ${endD.getUTCDate()}, ${String(endD.getUTCHours()).padStart(2, "0")}:00 UTC`;
  return {
    id: marketId(venue, asset, strike, start, hours),
    venue,
    asset,
    strikeApr: strike,
    windowStart: start,
    windowEnd: end,
    question: `Will ${asset} funding on ${VENUE_LABEL[venue]} average above ${Math.round(strike * 100)}% APR over the ${hours}h window ending ${endLabel}?`,
  };
}

type Combo = [Venue[], Asset[], number[]];
// [window hours, window offsets (0 = current, 1 = next, negative = past), combos]
const LAYOUT: [number, number[], Combo[]][] = [
  [24, [0], [
    [["phoenix", "pacifica", "hyperliquid"], ["SOL"], [0, 0.05, 0.1, 0.2]],
    [["pacifica", "hyperliquid"], ["BTC", "ETH"], [0.05, 0.1]],
    [["phoenix"], ["BTC", "ETH"], [0.1]],
  ]],
  [24, [1], [[["phoenix", "hyperliquid"], ["SOL"], [0.1]]]],
  [6, [0], [
    [["phoenix"], ["SOL"], [0, 0.05, 0.1, 0.2]],
    [["hyperliquid"], ["SOL"], [0.1]],
  ]],
  [6, [1], [[["phoenix"], ["SOL"], [0.1]]]],
  [24, [-1, -2, -3], [
    [["phoenix", "pacifica", "hyperliquid"], ["SOL"], [0.1]],
    [["phoenix"], ["SOL"], [0, 0.2]],
    [["hyperliquid"], ["BTC"], [0.05]],
    [["hyperliquid"], ["ETH"], [0.1]],
  ]],
  [6, [-1, -2, -3, -4], [[["phoenix"], ["SOL"], [0.05, 0.1]]]],
];

function fakeSignature(seed: string): string {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const bytes = createHash("sha512").update(seed).digest();
  let s = "";
  for (let i = 0; i < 88; i++) s += alphabet[(bytes[i % bytes.length] + i * 31) % 58];
  return s;
}

function resolve(s: FundingMarketSpec): { view: ResolutionView; samples: FundingSample[] } {
  const samples = settledSeries(s.venue, s.asset, s.windowStart, s.windowEnd);
  const expected = (s.windowEnd - s.windowStart) / HOUR;
  const twapApr = samples.reduce((a, x) => a + x.apr, 0) / Math.max(samples.length, 1);
  const coverage = samples.length / expected;
  const insufficientData = coverage < 0.8; // same rule as docs/RESOLUTION.md: resolves NO
  const samplesSha256 = createHash("sha256").update(canonicalSamplesJson(samples)).digest("hex");
  return {
    samples,
    view: {
      marketId: s.id,
      twapApr,
      sampleCount: samples.length,
      outcome: !insufficientData && twapApr > s.strikeApr ? "YES" : "NO",
      samplesSha256,
      resolvedAt: s.windowEnd + 900 + Math.floor(hash01("lag", s.id) * 1200),
      txSignature: fakeSignature(s.id),
      memo: null,
      memoSha256: samplesSha256,
      hashMatchesMemo: null,
      coverage,
      insufficientData,
      recomputed: false,
      mock: true,
    },
  };
}

function buildMarket(s: FundingMarketSpec, now: number): MarketView {
  const hours = (s.windowEnd - s.windowStart) / HOUR;
  const liquidityUsdc = 2000 + Math.round(hash01("liq", s.id) * 8) * 500;
  const resolvedAt = s.windowEnd + HOUR; // keeper resolves after the last hourly print settles
  if (now >= resolvedAt) {
    const { view } = resolve(s);
    return {
      spec: s,
      windowHours: hours,
      status: "resolved",
      tradingEndsAt: s.windowStart,
      yesPrice: view.outcome === "YES" ? 1 : 0,
      volumeUsdc: Math.round(800 + hash01("vol", s.id) * 9000),
      trades: 0,
      liquidityUsdc,
      pmAmmAddress: null,
      pmAmmMarketId: null,
      resolution: view,
    };
  }
  const inWindow = settledSeries(s.venue, s.asset, s.windowStart, Math.min(s.windowEnd, now));
  const realizedApr = inWindow.length ? inWindow.reduce((a, x) => a + x.apr, 0) / inWindow.length : null;
  const model = modelYesProb({
    strikeApr: s.strikeApr,
    windowStart: s.windowStart,
    windowEnd: s.windowEnd,
    now,
    realizedApr,
    realizedHours: inWindow.length,
    currentApr: currentSample(s.venue, s.asset).apr,
  });
  const drift = (hash01("px", s.id, Math.floor(now / 600)) - 0.5) * 0.04; // market ≠ model
  const elapsed = Math.max(0, Math.min(1, (now - s.windowStart) / (s.windowEnd - s.windowStart)));
  return {
    spec: s,
    windowHours: hours,
    status: now < s.windowStart ? "open" : "closed",
    tradingEndsAt: s.windowStart,
    yesPrice: Math.min(0.985, Math.max(0.015, model + drift)),
    volumeUsdc: Math.round((200 + hash01("vol", s.id) * 4000) * (0.3 + elapsed)),
    trades: 0,
    liquidityUsdc,
    pmAmmAddress: null,
    pmAmmMarketId: null,
    resolution: null,
  };
}

function allSpecs(now: number): FundingMarketSpec[] {
  const out: FundingMarketSpec[] = [];
  for (const [hours, offsets, combos] of LAYOUT)
    for (const off of offsets)
      for (const [venues, assets, strikes] of combos)
        for (const a of assets)
          for (const v of venues)
            for (const k of strikes) out.push(spec(v, a, k, windowStartFor(hours, now, off), hours));
  return out;
}

function findSpec(id: string): FundingMarketSpec | null {
  // Parse the id instead of scanning the layout, so links to old markets keep working.
  const m = /^(SOL|BTC|ETH)-(phoenix|pacifica|hyperliquid)-gt(\d+)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})Z-(\d+)h$/.exec(id);
  if (!m) return null;
  const start = Date.UTC(+m[4], +m[5] - 1, +m[6], +m[7], +m[8]) / 1000;
  const s = spec(m[2] as Venue, m[1] as Asset, +m[3] / 100, start, +m[9]);
  return s.id === id ? s : null;
}

export const mockData: DataSource = {
  async listMarkets(filter: MarketFilter = {}) {
    const now = nowSec();
    return allSpecs(now)
      .map((s) => buildMarket(s, now))
      .filter((m) => matchesFilter(m, filter))
      .sort((a, b) =>
        a.status !== "resolved" ? a.spec.windowEnd - b.spec.windowEnd || b.volumeUsdc - a.volumeUsdc : b.spec.windowEnd - a.spec.windowEnd,
      );
  },
  async getMarket(id) {
    const s = findSpec(id);
    return s ? buildMarket(s, nowSec()) : null;
  },
  async getFundingSeries(venue, asset, fromTs, toTs) {
    const series = settledSeries(venue, asset, fromTs, toTs);
    if (toTs > nowSec()) series.push(currentSample(venue, asset));
    return series;
  },
  async getResolution(id) {
    const m = await mockData.getMarket(id);
    return m?.resolution ?? null;
  },
  async getLatestRates() {
    const now = nowSec();
    const rows: LatestRate[] = [];
    for (const asset of ASSETS)
      for (const venue of VENUES) {
        const cur = currentSample(venue, asset);
        const last24 = settledSeries(venue, asset, now - 25 * HOUR, now).slice(-24);
        rows.push({
          venue,
          asset,
          market: cur.market,
          ts: cur.ts,
          apr: cur.apr,
          avg24hApr: last24.reduce((a, x) => a + x.apr, 0) / Math.max(last24.length, 1),
          kind: cur.kind,
        });
      }
    return rows;
  },
  async getResolutionSamples(id) {
    const m = await mockData.getMarket(id);
    if (!m || m.status !== "resolved") return null;
    return resolve(m.spec).samples;
  },
};
