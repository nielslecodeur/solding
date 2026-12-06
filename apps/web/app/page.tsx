import Link from "next/link";
import { data, DATA_IS_MOCK, type MarketFilter } from "@/lib/data";
import { ASSETS, WINDOWS } from "@/lib/constants";
import type { Asset } from "@/lib/types";
import { RatesTable } from "@/components/RatesTable";
import { FundingNow } from "@/components/FundingGauge";
import { IntroCard } from "@/components/learn/IntroCard";
import { PracticeStart } from "@/components/onboarding/PracticeStart";
import { MarketList } from "@/components/MarketList";
import { MockNote } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Home({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const filter: MarketFilter = {
    status: ["open", "closed"],
    asset: ASSETS.includes(one("asset") as Asset) ? (one("asset") as Asset) : undefined,
    windowHours: WINDOWS.includes(Number(one("window"))) ? Number(one("window")) : undefined,
  };
  const [rates, all] = await Promise.all([data.getLatestRates().catch(() => []), data.listMarkets(filter).catch(() => null)]);
  const now = Math.floor(Date.now() / 1000);
  const markets = (all ?? []).filter((m) => m.status === "open");
  const inWindow = (all ?? []).filter((m) => m.status === "closed");
  markets.sort((x, y) => x.tradingEndsAt - y.tradingEndsAt || Math.abs(x.yesPrice - 0.5) - Math.abs(y.yesPrice - 0.5));

  const href = (patch: Partial<Record<"asset" | "window", string | undefined>>) => {
    const cur = { asset: filter.asset, window: filter.windowHours?.toString(), ...patch };
    const q = Object.entries(cur).filter(([, v]) => v) as [string, string][];
    return (q.length ? `/?${new URLSearchParams(q)}` : "/") + "#markets";
  };

  return (
    <div className="space-y-10">
      <IntroCard />

      <section className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Bet on whether Solana traders
            <br />
            <span className="text-brand-600 dark:text-brand-400">pay more than normal.</span>
          </h1>
          <p className="mt-4 max-w-md text-zinc-600 dark:text-zinc-400">
            Every hour, traders betting on a price rise pay a small fee to those betting on a fall. That fee is <b>funding</b>. On
            Phoenix it sits at a <b>normal level</b> of 10.95 %/yr when markets are calm, and runs hot when everyone piles in. Pick a
            market, bet YES or NO on the next 6 or 24 hours, and get paid automatically when it ends.
          </p>
          <div className="mt-6 max-w-xs">
            <PracticeStart />
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <a
              href="#markets"
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              See the markets
            </a>
            <Link
              href="/learn"
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              How it works · 60 s
            </Link>
            <Link href="/hedge" className="px-2 py-2 text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
              Hedge my carry →
            </Link>
          </div>
        </div>
        <FundingNow
          rates={rates}
          details={
            <details className="mt-4 border-t border-zinc-200 pt-3 text-sm dark:border-zinc-800">
              <summary className="cursor-pointer text-zinc-500 hover:text-zinc-900 dark:hover:text-white">Compare venues (exact numbers)</summary>
              <div className="mt-3">
                <RatesTable rates={rates} />
              </div>
            </details>
          }
        />
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          [
            "1 · Pick a question",
            "Each market asks one thing: will funding average above the normal level over the next 6 or 24 hours? Betting closes when the clock starts.",
          ],
          [
            "2 · Bet YES or NO",
            "The price is the crowd's odds: YES at 60¢ means a 60 % chance. Each winning share pays $1, a losing one $0. Play money.",
          ],
          [
            "3 · Automatic, checkable result",
            "When the time is up, we average Phoenix's published hourly funding and pay winners. Anyone can re-check the math on the proofs page.",
          ],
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
              {markets.length} market{markets.length === 1 ? "" : "s"} you can bet on · closing soonest first{" "}
              {DATA_IS_MOCK ? <MockNote>mock data</MockNote> : <span className="text-xs">· live from Solana devnet</span>}
              {all === null && <MockNote>chain unavailable, retry shortly</MockNote>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <Chips items={[["All", undefined], ...ASSETS.map((a) => [a, a] as [string, string])]} current={filter.asset} make={(v) => href({ asset: v })} />
            <Chips items={[["6 h + 24 h", undefined], ["6 h", "6"], ["24 h", "24"]]} current={filter.windowHours?.toString()} make={(v) => href({ window: v })} />
          </div>
        </div>
        <MarketList markets={markets} now={now} />
      </section>

      {inWindow.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-xl font-semibold">Running now</h2>
            <p className="text-sm text-zinc-500">
              Betting is closed and the average is being counted, hour by hour. Open one to see who&apos;s winning. Results are posted
              a few minutes after the end.{" "}
              <Link href="/proofs" className="text-brand-600 hover:underline dark:text-brand-400">
                Past results and proofs →
              </Link>
            </p>
          </div>
          <MarketList markets={inWindow} now={now} />
        </section>
      )}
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
