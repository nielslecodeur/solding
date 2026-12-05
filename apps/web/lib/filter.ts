import type { MarketFilter, MarketView } from "./data";

export function matchesFilter(m: MarketView, f: MarketFilter): boolean {
  const st = f.status === undefined ? null : Array.isArray(f.status) ? f.status : [f.status];
  return (
    (!st || st.includes(m.status)) &&
    (!f.asset || m.spec.asset === f.asset) &&
    (!f.venue || m.spec.venue === f.venue) &&
    (!f.windowHours || m.windowHours === f.windowHours)
  );
}
