import type { Asset, FundingSample, Venue } from "../../../core/types.ts";

export interface VenueAdapter {
  venue: Venue;
  /** Venue's own market symbol for an asset. */
  market(asset: Asset): string;
  /** Settled funding with snapped ts in [startSec, endSec] (adapters may return a little extra; callers filter). */
  fetchSettled(asset: Asset, startSec: number, endSec: number): Promise<FundingSample[]>;
  /** Current/next-interval estimate; ts = next settlement boundary. */
  fetchPredicted(asset: Asset): Promise<FundingSample>;
}
