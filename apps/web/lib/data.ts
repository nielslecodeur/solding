// Data layer for the web app. Pages only talk to `data` (a DataSource); swap the implementation here
// when the keeper / pm-AMM client are live. Server-only (the mock uses node:crypto); client components
// import only *types* from here (erased at build).
import type { Asset, FundingMarketSpec, FundingResolution, FundingSample, Venue } from "./types";
import { mockData } from "./mock";

export type { Asset, FundingMarketSpec, FundingResolution, FundingSample, Venue };

export interface ResolutionView extends FundingResolution {
  resolvedAt: number; // unix seconds
  /** Solana tx that resolved the pm-AMM market (memo carries samplesSha256). */
  txSignature: string;
  /** true while signatures are fake (mock data). */
  mock: boolean;
}

export interface MarketView {
  spec: FundingMarketSpec;
  windowHours: number;
  /** open = tradable (window running or upcoming); resolved = payout known. */
  status: "open" | "resolved";
  /** pm-AMM YES price = implied probability, 0..1. NO price = 1 - yesPrice. */
  yesPrice: number;
  volumeUsdc: number;
  liquidityUsdc: number;
  /** pm-AMM market account on devnet (null while mocked). */
  pmAmmAddress: string | null;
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
  status?: MarketView["status"];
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

// INTEGRATION POINT: replace mockData with a keeper-backed source (published samples JSON + pm-AMM reads).
export const data: DataSource = mockData;
export const DATA_IS_MOCK = true;
