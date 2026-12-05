import type { Metadata } from "next";
import { data } from "@/lib/data";
import { HedgeCalculator, type HedgeMarket } from "@/components/HedgeCalculator";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hedge my carry" };

export default async function HedgePage() {
  const [markets, rates] = await Promise.all([data.listMarkets({ status: "open" }), data.getLatestRates()]);
  const hm: HedgeMarket[] = markets.map((m) => ({
    id: m.spec.id,
    venue: m.spec.venue,
    asset: m.spec.asset,
    strikeApr: m.spec.strikeApr,
    windowHours: m.windowHours,
    windowStart: m.spec.windowStart,
    windowEnd: m.spec.windowEnd,
    yesPrice: m.yesPrice,
  }));
  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Hedge my carry</h1>
        <div className="mt-3 space-y-1 text-zinc-600 dark:text-zinc-400">
          <p>
            <b className="text-zinc-900 dark:text-zinc-100">1.</b> A carry trade is long spot, short the perp: you collect funding, and your
            risk is funding dropping.
          </p>
          <p>
            <b className="text-zinc-900 dark:text-zinc-100">2.</b> A <b>NO</b> share on “TWAP &gt; strike” pays 1 mUSDC if funding averages at or
            below the strike over the window — exactly when your carry disappoints.
          </p>
          <p>
            <b className="text-zinc-900 dark:text-zinc-100">3.</b> Buy enough NO to replace the income you would earn at the strike; if funding
            stays high you only lose the premium.
          </p>
        </div>
      </div>
      <HedgeCalculator markets={hm} rates={rates.map((r) => ({ venue: r.venue, asset: r.asset, apr: r.apr }))} now={Math.floor(Date.now() / 1000)} />
    </div>
  );
}
