import type { Metadata } from "next";
import Link from "next/link";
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
            <b className="text-zinc-900 dark:text-zinc-100">1.</b> A carry trade means buying the coin and betting against it on the perp at
            the same time: price moves cancel out and you <b>collect funding</b> every hour. Your risk is funding dropping.
          </p>
          <p>
            <b className="text-zinc-900 dark:text-zinc-100">2.</b> A <b>NO</b> bet pays $1 per share when funding averages at or below the
            market&apos;s line over its 6 or 24 hours: exactly when your carry income disappoints.
          </p>
          <p>
            <b className="text-zinc-900 dark:text-zinc-100">3.</b> Buy enough NO to make up the income you&apos;d lose. If funding stays
            high, you only lose what you paid for the bet. Play money (devnet).{" "}
            <Link href="/learn" className="text-brand-600 hover:underline dark:text-brand-400">
              New to funding? 60-second guide →
            </Link>
          </p>
        </div>
      </div>
      <HedgeCalculator markets={hm} rates={rates.map((r) => ({ venue: r.venue, asset: r.asset, apr: r.apr }))} now={Math.floor(Date.now() / 1000)} />
    </div>
  );
}
