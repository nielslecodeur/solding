// Data layer for the web app. Pages only talk to `data` (a DataSource). Server-only; client components import
// only *types* from here (erased at build).
//   default : real data (lib/real.ts): pm-AMM markets on Solana devnet + venue funding APIs.
//   NEXT_PUBLIC_DATA_SOURCE=mock : deterministic offline mock (lib/mock.ts), trades simulated.
import type { Asset, FundingMarketSpec, FundingResolution, FundingSample, Venue } from "./types";
import { mockData } from "./mock";
import { realData } from "./real";

export type { Asset, FundingMarketSpec, FundingResolution, FundingSample, Venue };

export interface ResolutionView extends FundingResolution {
  /** On-chain outcome (pm-AMM has no INVALID: coverage < 80 % resolves NO). */
  outcome: "YES" | "NO" | "INVALID";
  resolvedAt: number | null;
  /** Solana tx that resolved the pm-AMM market (its memo carries samplesSha256). */
  txSignature: string | null;
  /** Memo text found in the resolution tx, if any. */
  memo: string | null;
  memoSha256: string | null;
  /** sha256 of the samples recomputed from the venue API === hash in the memo. null = not checkable. */
  hashMatchesMemo: boolean | null;
  /** Fraction of the window covered by settled samples. */
  coverage: number | null;
  /** coverage < 80 %: resolved NO by rule. */
  insufficientData: boolean;
  /** Samples were recomputed from the venue's public API (vs. taken from the memo only). */
  recomputed: boolean;
  /** true while signatures are fake (mock data). */
  mock: boolean;
}

export interface MarketView {
  spec: FundingMarketSpec;
  windowHours: number;
  /** open = trading (before windowStart); closed = window running or awaiting resolution; resolved = payout known. */
  status: "open" | "closed" | "resolved";
  /** pm-AMM endTs: trading closes at windowStart. */
  tradingEndsAt: number;
  /** pm-AMM YES price = implied probability, 0..1. NO price = 1 - yesPrice. */
  yesPrice: number;
  volumeUsdc: number;
  trades: number;
  /** mUSDC deposited as liquidity (LP shares). */
  liquidityUsdc: number;
  /** pm-AMM market account on devnet (null while mocked). */
  pmAmmAddress: string | null;
  /** Numeric pm-AMM market id (Spark's app routes by it). */
  pmAmmMarketId: number | null;
  resolution: ResolutionView | null;
}

export interface LatestRate {
  venue: Venue;
  asset: Asset;
  market: string;
  ts: number;
  apr: number; // current (predicted) funding, annualized fraction
  avg24hApr: number; // mean of last 24 settled hourly samples
  kind: FundingSample["kind"];
}

export interface MarketFilter {
  status?: MarketView["status"] | MarketView["status"][];
  asset?: Asset;
  venue?: Venue;
  windowHours?: number;
}

export interface DataSource {
  listMarkets(filter?: MarketFilter): Promise<MarketView[]>;
  getMarket(id: string): Promise<MarketView | null>;
  /** Hourly samples with fromTs <= ts < toTs (settled), plus the current predicted one if toTs > now. */
  getFundingSeries(venue: Venue, asset: Asset, fromTs: number, toTs: number): Promise<FundingSample[]>;
  getResolution(marketId: string): Promise<ResolutionView | null>;
  getLatestRates(): Promise<LatestRate[]>;
  /** Exact samples whose canonical JSON hashes to resolution.samplesSha256 (served at /api/proof/[id]). */
  getResolutionSamples(marketId: string): Promise<FundingSample[] | null>;
}

export const DATA_IS_MOCK = process.env.NEXT_PUBLIC_DATA_SOURCE === "mock";
export const data: DataSource = DATA_IS_MOCK ? mockData : realData;

