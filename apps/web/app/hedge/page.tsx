import type { Metadata } from "next";
import { socialMeta } from "@/lib/share";
import Link from "next/link";
import { data } from "@/lib/data";
import { HedgeCalculator, type HedgeMarket, type PerpSide } from "@/components/HedgeCalculator";
import { FundingCheck } from "@/components/phoenix/FundingCheck";

export const dynamic = "force-dynamic";
const DESCRIPTION =
  "See what funding costs your SOL-PERP, BTC-PERP or ETH-PERP position on Phoenix, then lock the next 6 or 24 hours with one YES or NO. Solana devnet, play money.";
export const metadata: Metadata = {
  title: "My funding",
  description: DESCRIPTION,
  ...socialMeta({ title: "My funding: what does funding cost your Phoenix perp?", description: DESCRIPTION, path: "/hedge" }),
};

export default async function HedgePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const side: PerpSide | undefined = sp.side === "long" ? "long" : sp.side === "short" || sp.side === "carry" ? "short" : undefined;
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
    <div className="space-y-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">My funding</h1>
        <p className="mt-3 text-zinc-400">
          Funding insurance for Phoenix perp traders. See what funding costs your SOL-PERP position, then lock the next 6 or 24 hours.
        </p>
      </div>

      <FundingCheck />

      <section className="space-y-4">
        <div className="max-w-3xl">
          <h2 className="text-xl font-semibold tracking-tight">Size a hedge by hand</h2>
          <div className="mt-3 space-y-2 text-sm text-zinc-400">
            <p>
              <b className="font-mono text-zinc-100">1.</b> On a perp like SOL-PERP, <b className="text-zinc-100">funding</b> is the fee longs pay
              shorts every hour (the other way round when it&apos;s negative). It&apos;s quoted as an APR: the hourly rate × 8,760. Calm markets sit
              at Phoenix&apos;s 10.95% APR baseline.
            </p>
            <p>
              <b className="font-mono text-zinc-100">2.</b> <b className="text-zinc-100">Long?</b> You pay funding, so your risk is it running hot.{" "}
              <b className="text-yes">YES</b> pays $1 a share if funding averages above the market&apos;s line over its window.{" "}
              <b className="text-zinc-100">Short, or running a carry trade</b> (spot long + perp short, collecting funding)? Your risk is funding
              dropping. <b className="text-no">NO</b> pays $1 a share if it averages at or below the line.
            </p>
            <p>
              <b className="font-mono text-zinc-100">3.</b> Buy enough shares to cover a window of funding. If funding behaves, you only lose the
              premium. Play money (devnet).{" "}
              <Link
                href="/learn"
                className="rounded text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                New to funding? 60-second guide →
              </Link>
            </p>
          </div>
        </div>
        <HedgeCalculator
          key={side ?? "default"}
          markets={hm}
          rates={rates.map((r) => ({ venue: r.venue, asset: r.asset, apr: r.apr }))}
          now={Math.floor(Date.now() / 1000)}
          initialSide={side}
        />
      </section>
    </div>
  );
}
