import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { RESOLUTION_RULE_URL } from "@/lib/constants";
import { socialMeta } from "@/lib/share";
import { FundingGauge } from "@/components/FundingGauge";
import { FundingDemo } from "@/components/learn/FundingDemo";

const LEARN_DESCRIPTION =
  "Phoenix funding in 60 seconds: longs pay shorts every hour, why it hurts, how YES/NO markets hedge it, and how every settlement is proven.";
export const metadata: Metadata = {
  title: "How it works",
  description: LEARN_DESCRIPTION,
  ...socialMeta({ title: "How Solding works: Phoenix funding in 60 seconds", description: LEARN_DESCRIPTION, path: "/learn" }),
};

export default function LearnPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-14">
      <header className="relative -mx-4 overflow-hidden border-y border-line px-4 py-10 sm:mx-0 sm:rounded-3xl sm:border sm:px-10 sm:py-14">
        <div aria-hidden className="dot-grid-purple mask-frame pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative">
          <div className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-brand-400">How it works · 60 seconds</div>
          <h1 className="mt-3 text-4xl font-semibold leading-[1.1] tracking-tight text-white sm:text-5xl">Funding insurance for Phoenix perps.</h1>
          <p className="mt-4 text-lg text-zinc-400">
            Five short steps for anyone who pays or earns funding. Everything here runs on Solana devnet with play money.
          </p>
        </div>
      </header>

      <Step n={1} title="Funding on Phoenix: hourly, longs pay shorts">
        <p>
          A <b>perp</b> (perpetual future) never expires, so it needs a mechanism to stay close to the spot price: <b>funding</b>. Every
          hour on Phoenix, the crowded side pays the other. Usually that&apos;s the buyers, so <b>longs pay shorts</b>.
        </p>
        <PayFlow />
        <p>
          When markets are calm, Phoenix funding usually sits at <b>10.95% APR</b>: the <b>Phoenix baseline</b>. When longs pile
          in, it <b>runs hot</b> above it. When shorts are crowded, it can dip below.
        </p>
        <div className="grid gap-6 rounded-2xl border border-line bg-surface p-5 sm:grid-cols-3">
          <FundingGauge apr={0.08} label="SOL-PERP · example" compact sub="below the baseline" />
          <FundingGauge apr={0.1095} label="SOL-PERP · example" compact sub="at the baseline" />
          <FundingGauge apr={0.14} label="SOL-PERP · example" compact sub="running hot" />
        </div>
        <Example>
          <b>$10,000 long SOL-PERP</b> at the 10.95% baseline pays about <b>$0.13 an hour</b>, or <b>$3 a day</b>. If funding runs hot
          at 22% APR, that doubles to <b>$6 a day</b>.
        </Example>
      </Step>

      <Step n={2} title="Why it hurts">
        <p>Funding is a cost or an income you don&apos;t control. It moves with the crowd, hour by hour.</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          <MiniCard title="You pay it · long">
            <b>$50,000 long SOL-PERP.</b> At the baseline: ~$15 a day. One day at 40% APR: ~$55. That&apos;s $40 gone even if SOL
            didn&apos;t move.
          </MiniCard>
          <MiniCard title="You earn it · short / carry / basis">
            <b>$100,000 carry</b> (long spot SOL, short SOL-PERP, price-neutral). At the baseline: ~$30 a day of income. If funding
            drops to zero, so does your yield, while the position stays on.
          </MiniCard>
        </ul>
      </Step>

      <Step n={3} title="The hedge: YES and NO as funding insurance">
        <p>
          Each market is one line, like <b className="font-mono">SOL-PERP funding &gt; 10.95% APR · 24h</b>. At the end of the window,
          we average Phoenix&apos;s hourly funding prints. <b className="text-yes">YES</b> pays <b>$1 a share</b> if the average is
          above the market&apos;s line (its <b>strike</b>, e.g. 10.95% APR), <b className="text-no">NO</b> pays $1 if it isn&apos;t. So YES pays exactly when longs overpay, and NO pays
          exactly when carry underearns.
        </p>
        <FundingDemo />
        <Example>
          <b>Long:</b> buy 25 YES at 40¢ on “SOL-PERP funding &gt; 10.95% APR · 24h” for <b>$10</b>. Funding runs hot → collect{" "}
          <b>$25</b>, enough to cover a day at ~29% APR on $50,000. <br />
          <b>Carry:</b> buy 27 NO at 15¢ on “SOL-PERP funding &gt; 10% APR · 24h” for about <b>$4</b>. Funding collapses → collect{" "}
          <b>$27</b>, most of a day&apos;s income on $100,000. Prices are examples; the live ones are on each market.
        </Example>
        <Link href="/hedge" className="inline-block text-sm font-semibold text-brand-400 hover:underline">
          Size a hedge for my position →
        </Link>
      </Step>

      <Step n={4} title="Or trade the view">
        <p>
          No position? Same markets, same rules. The price is the market&apos;s odds: YES at <b>40¢</b> means a 40% chance funding
          averages above the market&apos;s line (e.g. 10.95% APR).
        </p>
        <Example>
          Think SOL longs are about to pile in? Put <b>$50 on YES</b> at 40¢ → <b>125 shares</b> → <b>$125</b> if funding averages
          above that line. Otherwise you lose $50.
        </Example>
        <Link href="/#markets" className="inline-block text-sm font-semibold text-brand-400 hover:underline">
          See the open markets →
        </Link>
      </Step>

      <Step n={5} title="Settled from Phoenix, and anyone can check it">
        <ol className="grid gap-3 sm:grid-cols-3">
          <MiniCard title="Average">We take the hourly funding Phoenix publishes for those hours and average it. No one picks the number.</MiniCard>
          <MiniCard title="Settle">
            The result goes on Solana together with a fingerprint of the exact numbers used, in the same transaction.
          </MiniCard>
          <MiniCard title="Check">Anyone can download those numbers, re-do the math and compare the fingerprint.</MiniCard>
        </ol>
        <p className="text-sm text-zinc-400">
          If Phoenix publishes too few hours (under 80%), the market can&apos;t prove funding ran above the line, so it settles NO.
        </p>
        <Link href="/proofs" className="inline-block text-sm font-semibold text-brand-400 hover:underline">
          See every past settlement and its proof →
        </Link>
      </Step>

      <details className="group rounded-2xl border border-line bg-surface p-5 text-sm">
        <summary className="cursor-pointer list-none font-semibold text-white [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="mr-2 inline-block font-mono text-zinc-500 transition-transform group-open:rotate-90 motion-reduce:transition-none">
            ›
          </span>
          Details / exact rule
        </summary>
        <div className="mt-3 space-y-2 leading-relaxed text-zinc-400">
          <p>
            YES if the time-weighted average (TWAP) of Phoenix&apos;s settled hourly funding, annualized (hourly rate × 8,760), over the
            market&apos;s window [start, end) is strictly greater than the strike (10 % or 10.95 % APR). Otherwise NO. Coverage under
            80 % of the hours: NO (the pm-AMM has no void outcome).
          </p>
          <p>
            The keeper writes <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-zinc-200">solding:v1:&lt;id&gt;:&lt;YES|NO&gt;:&lt;twap&gt;:&lt;sha256&gt;</code> in an
            SPL memo of the resolution transaction; sha256 is taken over the canonical JSON of the samples used.
          </p>
          <p>Runs on Solana devnet, nothing real at stake. Priced by Spark&apos;s pm-AMM; $ = mUSDC play money.</p>
          <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className="inline-block font-medium text-brand-400 hover:underline">
            Full resolution rule →
          </a>
        </div>
      </details>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/hedge"
          className="inline-flex h-11 items-center rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        >
          Check my funding
        </Link>
        <Link
          href="/#markets"
          className="inline-flex h-11 items-center rounded-xl border border-line-strong px-5 text-sm font-semibold text-zinc-100 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        >
          See the markets
        </Link>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4 sm:gap-x-6">
      <div className="grid h-9 w-9 place-items-center rounded-xl border border-brand-500/40 bg-brand-500/15 font-mono text-sm font-semibold text-brand-400">
        0{n}
      </div>
      <div className="space-y-4 leading-relaxed text-zinc-400 [&_b]:font-semibold [&_b]:text-zinc-100">
        <h2 className="pt-0.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Example({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-r-xl border-l-2 border-brand-500 bg-brand-500/10 px-4 py-3 text-sm text-zinc-300">
      <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-400">Example</div>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function MiniCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="list-none rounded-2xl border border-line bg-surface p-4 text-sm">
      <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-white">{title}</div>
      <p className="mt-2 leading-relaxed text-zinc-400">{children}</p>
    </li>
  );
}

/** Longs → (fee every hour) → shorts. */
function PayFlow() {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5 text-center text-sm">
      <div className="flex-1">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-line-strong bg-surface-2 text-xl font-bold text-white">
          ↑
        </div>
        <div className="mt-2 font-semibold text-white">Longs</div>
        <div className="text-xs text-zinc-500">usually the crowded side</div>
      </div>
      <div className="flex-1">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-400">funding</div>
        <div className="relative my-2 h-0.5 bg-brand-500">
          <span className="absolute -right-1 -top-[7px] text-brand-500">▶</span>
        </div>
        <div className="text-xs text-zinc-500">settled every hour</div>
      </div>
      <div className="flex-1">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-line-strong bg-surface-2 text-xl font-bold text-white">
          ↓
        </div>
        <div className="mt-2 font-semibold text-white">Shorts</div>
        <div className="text-xs text-zinc-500">incl. carry / basis traders</div>
      </div>
    </div>
  );
}
