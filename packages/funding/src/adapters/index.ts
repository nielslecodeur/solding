import type { Venue } from "../../../core/types.ts";
import { hyperliquid } from "./hyperliquid.ts";
import { pacifica } from "./pacifica.ts";
import { phoenix } from "./phoenix.ts";
import type { VenueAdapter } from "./types.ts";

export const ADAPTERS: Record<Venue, VenueAdapter> = { hyperliquid, pacifica, phoenix };
export type { VenueAdapter };
