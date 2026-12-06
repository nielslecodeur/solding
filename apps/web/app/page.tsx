import Link from "next/link";
import type { ReactNode } from "react";
import { data, DATA_IS_MOCK, type MarketFilter } from "@/lib/data";
import { ASSETS, WINDOWS } from "@/lib/constants";
import type { Asset } from "@/lib/types";
import { RatesTable } from "@/components/RatesTable";
import { FundingNow } from "@/components/FundingGauge";
import { IntroCard } from "@/components/learn/IntroCard";
import { PracticeStart } from "@/components/onboarding/PracticeStart";
import { MarketList } from "@/components/MarketList";
import { MockNote, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

const BTN_OUTLINE =
  "inline-flex h-11 items-center rounded-xl border border-line-strong px-4 text-sm font-semibold text-zinc-100 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400";

const BIG = "text-2xl sm:text-3xl";

const STEPS = [
  [
    "Pick a question",
    "Each market asks one thing: will funding average above the normal level over the next 6 or 24 hours? Betting closes when the clock starts.",
  ],
  [
    "Bet YES or NO",
    "The price is the crowd's odds: YES at 60¢ means a 60 % chance. Each winning share pays $1, a losing one $0. Play money.",
  ],
  [
    "Automatic, checkable result",
    "When the time is up, we average Phoenix's published hourly funding and pay winners. Anyone can re-check the math on the proofs page.",
  ],
];

export default async function Home({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const filter: MarketFilter = {
    status: ["open", "closed"],
    asset: ASSETS.includes(one("asset") as Asset) ? (one("asset") as Asset) : undefined,
    windowHours: WINDOWS.includes(Number(one("window"))) ? Number(one("window")) : undefined,
  };
  // The unfiltered list only feeds the hero counters (chain reads are cached server-side, so it's cheap).
  const [rates, all, everything] = await Promise.all([
    data.getLatestRates().catch(() => []),
    data.listMarkets(filter).catch(() => null),
    data.listMarkets().catch(() => null),
  ]);
  const now = Math.floor(Date.now() / 1000);
  const markets = (all ?? []).filter((m) => m.status === "open");
  const inWindow = (all ?? []).filter((m) => m.status === "closed");
  markets.sort((x, y) => x.tradingEndsAt - y.tradingEndsAt || Math.abs(x.yesPrice - 0.5) - Math.abs(y.yesPrice - 0.5));
  const count = (st: "open" | "closed" | "resolved") => (everything ? everything.filter((m) => m.status === st).length : "–");

  const href = (patch: Partial<Record<"asset" | "window", string | undefined>>) => {
    const cur = { asset: filter.asset, window: filter.windowHours?.toString(), ...patch };
    const q = Object.entries(cur).filter(([, v]) => v) as [string, string][];
    return (q.length ? `/?${new URLSearchParams(q)}` : "/") + "#markets";
  };

  return (
    <div className="space-y-16 sm:space-y-20">
      <IntroCard />

      {/* Hero: dot-matrix frame (mint dots fading toward the center) + live funding card on the right. */}
      <section className="relative -mx-4 overflow-hidden border-y border-line px-4 py-10 sm:mx-0 sm:rounded-3xl sm:border sm:px-8 sm:py-14 lg:px-12">
        <div aria-hidden className="dot-grid mask-frame pointer-events-none absolute inset-0 opacity-50" />
        <div aria-hidden className="pointer-events-none absolute -top-32 left-[-10%] h-72 w-[60%] rounded-full bg-brand-500/15 blur-3xl" />
        <div className="relative grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-12">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface/80 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-300">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-brand-400" />
              Funding-rate prediction markets on Solana
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl">
              Bet on whether Solana traders
              <br />
              <span className="bg-linear-to-r from-brand-400 to-mint bg-clip-text text-transparent">pay more than normal.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-zinc-400 [&_b]:font-semibold [&_b]:text-zinc-100">
              Every hour, traders betting on a price rise pay a small fee to those betting on a fall. That fee is <b>funding</b>. On
              Phoenix it sits at a <b>normal level</b> of 10.95 %/yr when markets are calm, and runs hot when everyone piles in. Pick a
              market, bet YES or NO on the next 6 or 24 hours, and get paid automatically when it ends.
            </p>
            <div className="mt-8 max-w-sm">
              <PracticeStart />
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a href="#markets" className={BTN_OUTLINE}>
                See the markets
              </a>
              <Link href="/learn" className={BTN_OUTLINE}>
                How it works · 60 s
              </Link>
              <Link href="/hedge" className="px-2 py-2 text-sm font-semibold text-brand-400 hover:underline">
                Hedge my carry →
              </Link>
            </div>
          </div>
          <FundingNow
            rates={rates}
            stats={
              <>
                <StatCell>
                  <Stat label="Open" value={<span className={`${BIG} text-mint`}>{count("open")}</span>} sub="markets" />
                </StatCell>
                <StatCell>
                  <Stat label="Running" value={<span className={`${BIG} text-white`}>{count("closed")}</span>} sub="counting now" />
                </StatCell>
                <StatCell>
                  <Stat label="Results" value={<span className={`${BIG} text-white`}>{count("resolved")}</span>} sub="posted" />
                </StatCell>
              </>
            }
            details={
              <details className="group mt-4 border-t border-line pt-3 text-sm">
                <summary className="cursor-pointer list-none font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-500 transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className="mr-1.5 inline-block transition-transform group-open:rotate-90 motion-reduce:transition-none">
                    ›
                  </span>
                  Compare venues (exact numbers)
                </summary>
                <div className="mt-3">
                  <RatesTable rates={rates} />
                </div>
              </details>
            }
          />
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">How it works</h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border border-line bg-surface p-5">
              <div className="font-mono text-sm font-semibold text-brand-400">0{i + 1}</div>
              <div className="mt-3 font-semibold text-white">{t}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="markets" className="scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Open markets</h2>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-400">
              <span>
                {markets.length} market{markets.length === 1 ? "" : "s"} you can bet on · closing soonest first
              </span>
              {DATA_IS_MOCK ? <MockNote>mock data</MockNote> : <span className="font-mono text-xs text-zinc-500">· live from Solana devnet</span>}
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
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Running now</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-zinc-400">
              Betting is closed and the average is being counted, hour by hour. Open one to see who&apos;s winning. Results are posted
              a few minutes after the end.{" "}
              <Link href="/proofs" className="font-medium text-brand-400 hover:underline">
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

function StatCell({ children }: { children: ReactNode }) {
  return <div className="bg-surface p-3 sm:p-4">{children}</div>;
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
    <div className="flex gap-0.5 rounded-xl border border-line bg-surface p-1">
      {items.map(([label, v]) => (
        <Link
          key={label}
          href={make(v)}
          scroll={false}
          aria-current={current === v ? "true" : undefined}
          className={`rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brand-400 ${
            current === v ? "bg-white text-black" : "text-zinc-400 hover:bg-surface-2 hover:text-white"
          }`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
