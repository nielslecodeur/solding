// SERVER-ONLY data for a market's link preview (page metadata + opengraph-image). Fast by construction: the spec
// comes from the id (no RPC), the chain read and the Phoenix ticker are raced against short timeouts, so a slow
// devnet RPC never holds a crawler past its deadline; a timed-out read degrades the card, it never breaks it.
import { data, type MarketView } from "@/lib/data";
import { isTestSpec, specFromId } from "@/lib/lineup";
import { getPhoenixTicker } from "@/lib/phoenix/market";
import type { FundingMarketSpec } from "@/lib/types";

export interface MarketPreview {
  spec: FundingMarketSpec;
  /** null = the chain read timed out or failed (card shows the question without odds). */
  view: MarketView | null;
  /** Live Phoenix funding (APR fraction), null when not asked, not cheap or not relevant (settled). */
  fundingApr: number | null;
  now: number;
}

/** p's value, or undefined if it fails or takes longer than ms. */
const within = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> => {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<undefined>((r) => {
    t = setTimeout(() => r(undefined), ms);
  });
  return Promise.race([p.catch(() => undefined), timer]).finally(() => clearTimeout(t));
};

export function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * null = no such market (bad id, hidden test market, or the chain says it does not exist).
 * The chain read keeps running after a timeout and fills the shared cache, so the next request is fast.
 */
export async function loadMarketPreview(id: string, opts: { funding?: boolean; ms?: number } = {}): Promise<MarketPreview | null> {
  const spec = specFromId(id);
  if (!spec || (isTestSpec(spec.id) && process.env.SHOW_TEST_MARKETS !== "1")) return null;
  const now = Math.floor(Date.now() / 1000);
  const wantFunding = opts.funding && spec.venue === "phoenix" && now < spec.windowEnd + 3600;
  const [m, t] = await Promise.all([
    within(data.getMarket(spec.id), opts.ms ?? 2500),
    wantFunding ? within(getPhoenixTicker(spec.asset), 1500) : undefined,
  ]);
  if (m === null) return null; // the chain answered: no such market
  const view = m ?? null; // undefined = timed out / failed
  const fundingApr = t && view?.status !== "resolved" && Number.isFinite(t.fundingApr) ? t.fundingApr : null;
  return { spec: view?.spec ?? spec, view, fundingApr, now };
}
