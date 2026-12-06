import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { RESOLUTION_RULE_URL } from "@/lib/constants";
import { FundingGauge } from "@/components/FundingGauge";
import { FundingDemo } from "@/components/learn/FundingDemo";

export const metadata: Metadata = {
  title: "How it works",
  description: "Funding in 60 seconds: what it is, why it runs hot, what you bet on, and how every result is proven.",
};

export default function LearnPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <header>
        <div className="text-sm font-medium text-brand-600 dark:text-brand-400">How it works · 60 seconds</div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Bet on whether traders pay more than normal.</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          Five short steps. No trading experience needed, and everything here uses play money.
        </p>
      </header>

      <Step n={1} title="Funding is a fee traders pay each other, every hour">
        <p>
          On a <b>perp</b> (a “perpetual future”), traders bet on a price with no end date. Those betting the price goes up are{" "}
          <b>longs</b>, those betting it goes down are <b>shorts</b>. To keep things balanced, the crowded side pays the other side a
          small fee every hour. When everyone bets on the price going up, <b>longs pay shorts</b>. That fee is <b>funding</b>.
        </p>
        <PayFlow />
        <Example>
          You hold a $10,000 bet that SOL goes up. Funding is at the normal level, 10.95 %/yr: you pay about <b>$0.13 an hour</b>, or{" "}
          <b>$3 a day</b>. If the market runs hot at 22 %/yr, that doubles to <b>$6 a day</b>.
        </Example>
      </Step>

      <Step n={2} title="Calm, normal, hot">
        <p>
          On Phoenix (an exchange on Solana), funding has a floor: when the market is calm it sits at <b>10.95 %/yr</b>. We call that
          the <b>normal level</b>. When traders pile into longs, it <b>runs hot</b> and goes above. When more people bet on a fall, it
          can drop below.
        </p>
        <div className="card grid gap-5 p-4 sm:grid-cols-3">
          <FundingGauge apr={0.08} label="Example" compact sub="below normal" />
          <FundingGauge apr={0.1095} label="Example" compact sub="at the normal level" />
          <FundingGauge apr={0.14} label="Example" compact sub="running hot" />
        </div>
      </Step>

      <Step n={3} title="You bet YES or NO on whether it runs hot">
        <p>
          Each market asks one question, like <i>“Will SOL traders pay more than the normal funding over these 24 hours?”</i> When
          betting closes, the clock starts: every hourly payment is recorded, and at the end we take the average.
        </p>
        <FundingDemo />
        <Example>
          Prices are the crowd&apos;s odds. If YES costs <b>40¢</b>, the crowd gives it a 40 % chance. Bet <b>$50 on YES</b> → you get{" "}
          <b>125 shares</b> → <b>$125</b> if YES wins. Otherwise you lose $50.
        </Example>
      </Step>

      <Step n={4} title="Who needs this? Carry traders">
        <p>
          Some traders buy SOL and, at the same time, bet against it on the perp. Price moves cancel out, and they simply{" "}
          <b>collect funding</b> every hour, like interest. Their risk: funding drops and the income dries up. A <b>NO</b> bet pays
          exactly when funding is low, so it works like insurance on that income.
        </p>
        <Link href="/hedge" className="inline-block text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
          Size a hedge for your carry →
        </Link>
      </Step>

      <Step n={5} title="Results are automatic, and anyone can check them">
        <ol className="grid gap-3 sm:grid-cols-3">
          <MiniCard title="Average">We take the hourly funding Phoenix publishes for those hours and average it. No one picks the number.</MiniCard>
          <MiniCard title="Post">
            The result goes on Solana together with a fingerprint of the exact numbers used, in the same transaction.
          </MiniCard>
          <MiniCard title="Check">Anyone can download those numbers, re-do the math and compare the fingerprint.</MiniCard>
        </ol>
        <p className="text-sm">
          If Phoenix publishes too few hours (under 80 %), the market can&apos;t prove funding ran hot, so it resolves NO.
        </p>
        <Link href="/proofs" className="inline-block text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
          See every past result and its proof →
        </Link>
      </Step>

      <details className="card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Details / exact rule</summary>
        <div className="mt-2 space-y-2 text-zinc-600 dark:text-zinc-400">
          <p>
            YES if the time-weighted average (TWAP) of Phoenix&apos;s settled hourly funding, annualized (hourly rate × 8,760), over the
            market&apos;s window [start, end) is strictly greater than the strike (10 % or 10.95 % APR). Otherwise NO. Coverage under
            80 % of the hours: NO (the pm-AMM has no void outcome).
          </p>
          <p>
            The keeper writes <code className="font-mono text-xs">solding:v1:&lt;id&gt;:&lt;YES|NO&gt;:&lt;twap&gt;:&lt;sha256&gt;</code> in an
            SPL memo of the resolution transaction; sha256 is taken over the canonical JSON of the samples used.
          </p>
          <p>Runs on Solana devnet, nothing real at stake. Priced by Spark&apos;s pm-AMM; $ = mUSDC play money.</p>
          <a href={RESOLUTION_RULE_URL} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
            Full resolution rule →
          </a>
        </div>
      </details>

      <div className="flex flex-wrap gap-3">
        <Link href="/#markets" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          See the markets
        </Link>
        <Link
          href="/hedge"
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Hedge my carry
        </Link>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-4">
      <div className="grid h-8 w-8 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">{n}</div>
      <div className="space-y-3 text-zinc-700 dark:text-zinc-300">
        <h2 className="pt-0.5 text-xl font-semibold text-zinc-900 dark:text-white">{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Example({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border-l-4 border-brand-500 bg-brand-50/70 px-4 py-3 text-sm dark:bg-brand-500/10">
      <div className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-400">Example</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function MiniCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="card list-none p-3 text-sm">
      <div className="font-semibold text-zinc-900 dark:text-white">{title}</div>
      <p className="mt-1 text-zinc-600 dark:text-zinc-400">{children}</p>
    </li>
  );
}

/** Longs → (fee every hour) → shorts. */
function PayFlow() {
  return (
    <div className="card flex items-center justify-between gap-3 p-4 text-center text-sm">
      <div className="flex-1">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          ↑
        </div>
        <div className="mt-1 font-semibold">Longs</div>
        <div className="text-xs text-zinc-500">bet the price goes up (the crowd)</div>
      </div>
      <div className="flex-1">
        <div className="text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-400">funding</div>
        <div className="relative my-1 h-0.5 bg-brand-500">
          <span className="absolute -right-1 -top-[7px] text-brand-500">▶</span>
        </div>
        <div className="text-xs text-zinc-500">paid every hour</div>
      </div>
      <div className="flex-1">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-rose-100 text-xl font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
          ↓
        </div>
        <div className="mt-1 font-semibold">Shorts</div>
        <div className="text-xs text-zinc-500">bet the price goes down</div>
      </div>
    </div>
  );
}
