import Link from "next/link";
import { data, DATA_IS_MOCK, type MarketFilter } from "@/lib/data";
import { ASSETS, VENUES, VENUE_LABEL, WINDOWS } from "@/lib/constants";
import type { Asset, Venue } from "@/lib/types";
import { RatesTable } from "@/components/RatesTable";
import { MarketList } from "@/components/MarketList";
import { MockNote } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Home({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const filter: MarketFilter = {
    status: "open",
    asset: ASSETS.includes(one("asset") as Asset) ? (one("asset") as Asset) : undefined,
    venue: VENUES.includes(one("venue") as Venue) ? (one("venue") as Venue) : undefined,
    windowHours: WINDOWS.includes(Number(one("window"))) ? Number(one("window")) : undefined,
  };
  const [rates, markets] = await Promise.all([data.getLatestRates(), data.listMarkets(filter)]);
  const now = Math.floor(Date.now() / 1000);
  markets.sort((x, y) => Math.abs(x.yesPrice - 0.5) - Math.abs(y.yesPrice - 0.5)); // most contested first

  const href = (patch: Partial<Record<"asset" | "venue" | "window", string | undefined>>) => {
    const cur = { asset: filter.asset, venue: filter.venue, window: filter.windowHours?.toString(), ...patch };
    const q = Object.entries(cur).filter(([, v]) => v) as [string, string][];
    return (q.length ? `/?${new URLSearchParams(q)}` : "/") + "#markets";
  };

  return (
    <div className="space-y-10">
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Trade the funding rate.
            <br />
            <span className="text-brand-600 dark:text-brand-400">Hedge your carry.</span>
          </h1>
          <p className="mt-4 max-w-md text-zinc-600 dark:text-zinc-400">
            Yes/no markets on where Solana perp funding will average over the next 6 or 24 hours. Priced by Spark&apos;s
            pm-AMM, resolved automatically from published funding data, with a public proof for every payout.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href="#markets" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
              Browse markets
            </a>
            <Link
              href="/hedge"
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Hedge my carry →
            </Link>
          </div>
        </div>
        <RatesTable rates={rates} />
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["1 · Pick a window", "Each market asks one question: will funding on a venue average above a strike over a fixed 6h or 24h window?"],
          ["2 · Buy YES or NO", "Shares pay 1 mUSDC if right, 0 if wrong. The price is the market's probability, quoted by the pm-AMM from block one."],
          ["3 · Auto-resolution", "After the window, our keeper averages the hourly funding prints, resolves on-chain and publishes the samples + sha256."],
        ].map(([t, d]) => (
          <div key={t} className="card p-4">
            <div className="text-sm font-semibold">{t}</div>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{d}</p>
          </div>
        ))}
      </section>

      <section id="markets" className="scroll-mt-24 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Open markets</h2>
            <p className="text-sm text-zinc-500">
              {markets.length} market{markets.length === 1 ? "" : "s"} · most contested first · YES % = implied probability{" "}
              {DATA_IS_MOCK && <MockNote>mock data</MockNote>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <Chips items={[["All", undefined], ...ASSETS.map((a) => [a, a] as [string, string])]} current={filter.asset} make={(v) => href({ asset: v })} />
            <Chips
              items={[["All venues", undefined], ...VENUES.map((v) => [VENUE_LABEL[v], v] as [string, string])]}
              current={filter.venue}
              make={(v) => href({ venue: v })}
            />
            <Chips items={[["6h + 24h", undefined], ["6h", "6"], ["24h", "24"]]} current={filter.windowHours?.toString()} make={(v) => href({ window: v })} />
          </div>
        </div>
        <MarketList markets={markets} now={now} />
      </section>
    </div>
  );
}

function Chips({
  items,
  current,
  make,
}: {
  items: [string, string | undefined][];
  current: string | undefined;
  make: (v: string | undefined) => string;
}) {
  return (
    <div className="flex overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      {items.map(([label, v]) => (
        <Link
          key={label}
          href={make(v)}
          scroll={false}
          className={`px-2.5 py-1 ${
            current === v
              ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
              : "bg-white text-zinc-600 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
          }`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
