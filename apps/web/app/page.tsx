import type { Metadata } from "next";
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
import { FundingCheck } from "@/components/phoenix/FundingCheck";
import { MockNote, Stat } from "@/components/ui";
import { HOME_DESCRIPTION, socialMeta } from "@/lib/share";

export const dynamic = "force-dynamic";
export const metadata: Metadata = socialMeta({ title: "Solding — Funding insurance for Phoenix perps", description: HOME_DESCRIPTION, path: "/" });

type SP = Promise<Record<string, string | string[] | undefined>>;

const BTN_OUTLINE =
  "inline-flex h-11 items-center rounded-xl border border-line-strong px-4 text-sm font-semibold text-zinc-100 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400";

const BIG = "text-2xl sm:text-3xl";

const BTN_PRIMARY =
  "inline-flex h-11 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400";

const STEPS = [
  [
    "Check your funding",
    "Phoenix settles funding every hour: when the APR is positive, longs pay shorts. See what your SOL, BTC or ETH perp pays or earns right now.",
  ],
  [
    "Lock it with YES or NO",
    "Each market is one line: “SOL-PERP funding > 10.95% APR · 24h”. YES pays $1 a share if the average runs above it (longs' hedge), NO pays if it doesn't (carry hedge).",
  ],
  [
    "Settled from Phoenix, provably",
    "At the end of the window we average Phoenix's published hourly funding and settle on Solana with a fingerprint of the inputs. Re-check any result on Proofs.",
  ],
];

/** Two personas: who pays funding, who earns it, and which side covers each. Illustrative prices. */
const PERSONAS = [
  {
    key: "long",
    tag: "You pay funding",
    who: "Long SOL-PERP",
    side: "YES" as const,
    risk: "A funding spike eats your PnL, even when price goes your way.",
    example: (
      <>
        <b>$50,000 long</b> at the 10.95% baseline pays about <b>$15 a day</b>. Buy <b>25 YES at 40¢</b> on “SOL-PERP funding &gt;
        10.95% APR · 24h” for <b>$10</b>. Funding runs hot → you collect <b>$25</b>, enough to cover a day at ~29% APR. It stays at
        the baseline → you lose the $10, and your funding bill stayed low.
      </>
    ),
    cta: "Hedge my long",
  },
  {
    key: "short",
    tag: "You earn funding",
    who: "Short · carry · basis",
    side: "NO" as const,
    risk: "Funding drops and your yield dries up, while your hedge stays on.",
    example: (
      <>
        <b>$100,000 carry</b> (spot SOL + short SOL-PERP) earns about <b>$30 a day</b> at the baseline. Buy <b>27 NO at 15¢</b> on
        “SOL-PERP funding &gt; 10% APR · 24h” for about <b>$4</b>. Funding collapses → you collect <b>$27</b>, most of the day&apos;s
        income. It holds → you keep the carry, minus $4.
      </>
    ),
    cta: "Hedge my carry",
  },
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
    <div className="space-y-12 sm:space-y-20">
      <IntroCard />

      {/* Hero: dot-matrix frame (mint dots fading toward the center) + live funding card on the right. */}
      <section className="relative -mx-4 overflow-hidden border-y border-line px-4 py-8 sm:mx-0 sm:rounded-3xl sm:border sm:px-8 sm:py-14 lg:px-12">
        <div aria-hidden className="dot-grid mask-frame pointer-events-none absolute inset-0 opacity-50" />
        <div aria-hidden className="pointer-events-none absolute -top-32 left-[-10%] h-72 w-[60%] rounded-full bg-brand-500/15 blur-3xl" />
        <div className="relative grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-12">
          {/* Phones: the primary CTA moves right under the headline (flex order) so it shows on the first screen. */}
          <div className="flex flex-col lg:block">
            <span className="inline-flex self-start items-center gap-2 rounded-full border border-line-strong bg-surface/80 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-300">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-orange-500" />
              Funding insurance for Phoenix perps
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl">
              Funding moves.
              <br />
              <span className="bg-linear-to-r from-brand-400 to-mint bg-clip-text text-transparent">Your PnL shouldn&apos;t.</span>
            </h1>
            <p className="order-1 mt-6 max-w-lg text-base leading-relaxed text-zinc-400 [&_b]:font-semibold [&_b]:text-zinc-100">
              On Phoenix, <b>longs pay shorts every hour</b>. Long? A funding spike eats your PnL. Short, carry or basis? A funding drop
              kills your yield. <b>Lock the next 6 or 24 hours of funding with a one-click hedge</b>: YES covers longs, NO covers carry.
            </p>
            <p className="order-1 mt-3 max-w-lg font-mono text-[11px] uppercase tracking-wider text-zinc-500">
              Phoenix public API · Spark pm-AMM · Solana devnet, play money
            </p>
            <div className="mt-6 max-w-sm lg:mt-8">
              <PracticeStart />
            </div>
            <div className="order-1 mt-6 flex flex-wrap items-center gap-3">
              <Link href="/hedge" className={BTN_OUTLINE}>
                Check my funding
              </Link>
              <a href="#markets" className={BTN_OUTLINE}>
                See the markets
              </a>
              <Link href="/learn" className="px-2 py-2 text-sm font-semibold text-brand-400 hover:underline">
                How it works · 60 s →
              </Link>
            </div>
          </div>
          <FundingNow
            rates={rates}
            stats={
              <>
                <StatCell>
                  <Stat label="Open" value={<span className={`${BIG} text-mint`}>{count("open")}</span>} sub="hedges to buy" />
                </StatCell>
                <StatCell>
                  <Stat label="Running" value={<span className={`${BIG} text-white`}>{count("closed")}</span>} sub="windows live" />
                </StatCell>
                <StatCell>
                  <Stat label="Settled" value={<span className={`${BIG} text-white`}>{count("resolved")}</span>} sub="with proofs" />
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

      <FundingCheck compact />

      <section className="space-y-6" aria-labelledby="who">
        <div>
          <h2 id="who" className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Which side of funding are you on?
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
            Every Phoenix perp position either pays funding or earns it. YES covers the side that pays, NO the side that earns. Prices below are examples.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {PERSONAS.map((p) => {
            const yes = p.side === "YES";
            return (
              <div
                key={p.key}
                className="flex flex-col rounded-2xl border border-line bg-surface p-5 transition-colors duration-200 hover:border-line-strong sm:p-6"
                data-testid={`persona-${p.key}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="label-mono">{p.who}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${
                      yes ? "border-yes/25 bg-yes/10 text-yes" : "border-no-mark/30 bg-no-mark/10 text-no"
                    }`}
                  >
                    Protect with {p.side}
                  </span>
                </div>
                <h3 className="mt-3 text-xl font-semibold tracking-tight text-white sm:text-2xl">{p.tag}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{p.risk}</p>
                <div
                  className={`mt-4 rounded-r-xl border-l-2 px-4 py-3 text-sm leading-relaxed text-zinc-300 [&_b]:font-semibold [&_b]:text-white ${
                    yes ? "border-yes bg-yes/[0.06]" : "border-no-mark bg-no-mark/[0.06]"
                  }`}
                >
                  {p.example}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-3 pt-5">
                  <Link href={`/hedge?side=${p.key}`} className={BTN_PRIMARY}>
                    {p.cta} →
                  </Link>
                  <a href="#markets" className="px-1 py-2 text-sm font-semibold text-zinc-400 transition-colors hover:text-white">
                    See {p.side} prices
                  </a>
                </div>
              </div>
            );
          })}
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
            <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Or trade the view</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
              No position needed: if you think funding runs hot (or cools off), take YES or NO on the same markets.
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-400">
              <span>
                {markets.length} open market{markets.length === 1 ? "" : "s"} · closing soonest first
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
              Trading is closed and Phoenix&apos;s hourly funding is being averaged, print by print. Open one to see the live average vs
              its line (e.g. 10.95% APR). Results settle a few minutes after the window ends.{" "}
              <Link href="/proofs" className="font-medium text-brand-400 hover:underline">
                Past settlements and proofs →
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
          className={`flex min-h-11 items-center rounded-lg px-3 font-mono text-xs font-medium sm:min-h-0 sm:py-1.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brand-400 ${
            current === v ? "bg-white text-black" : "text-zinc-400 hover:bg-surface-2 hover:text-white"
          }`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
