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
    <div className="mx-auto max-w-3xl space-y-14">
      <header className="relative -mx-4 overflow-hidden border-y border-line px-4 py-10 sm:mx-0 sm:rounded-3xl sm:border sm:px-10 sm:py-14">
        <div aria-hidden className="dot-grid-purple mask-frame pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative">
          <div className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-brand-400">How it works · 60 seconds</div>
          <h1 className="mt-3 text-4xl font-semibold leading-[1.1] tracking-tight text-white sm:text-5xl">Bet on whether traders pay more than normal.</h1>
          <p className="mt-4 text-lg text-zinc-400">
            Five short steps. No trading experience needed, and everything here uses play money.
          </p>
        </div>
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
        <div className="grid gap-6 rounded-2xl border border-line bg-surface p-5 sm:grid-cols-3">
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
        <Link href="/hedge" className="inline-block text-sm font-semibold text-brand-400 hover:underline">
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
        <p className="text-sm text-zinc-400">
          If Phoenix publishes too few hours (under 80 %), the market can&apos;t prove funding ran hot, so it resolves NO.
        </p>
        <Link href="/proofs" className="inline-block text-sm font-semibold text-brand-400 hover:underline">
          See every past result and its proof →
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
          href="/#markets"
          className="inline-flex h-11 items-center rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        >
          See the markets
        </Link>
        <Link
          href="/hedge"
          className="inline-flex h-11 items-center rounded-xl border border-line-strong px-5 text-sm font-semibold text-zinc-100 transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        >
          Hedge my carry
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
        <div className="text-xs text-zinc-500">bet the price goes up (the crowd)</div>
      </div>
      <div className="flex-1">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-400">funding</div>
        <div className="relative my-2 h-0.5 bg-brand-500">
          <span className="absolute -right-1 -top-[7px] text-brand-500">▶</span>
        </div>
        <div className="text-xs text-zinc-500">paid every hour</div>
      </div>
      <div className="flex-1">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-line-strong bg-surface-2 text-xl font-bold text-white">
          ↓
        </div>
        <div className="mt-2 font-semibold text-white">Shorts</div>
        <div className="text-xs text-zinc-500">bet the price goes down</div>
      </div>
    </div>
  );
}
