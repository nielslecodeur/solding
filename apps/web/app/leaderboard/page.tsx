import type { Metadata } from "next";
import { socialMeta } from "@/lib/share";
import Link from "next/link";
import { after } from "next/server";
import { leaderboard, ledgerSettled, type Leaderboard } from "@/lib/leaderboard";
import { LeaderboardTable, WarmingRefresher } from "@/components/portfolio/LeaderboardTable";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const DESCRIPTION =
  "Who reads Phoenix funding best. Ranked by profit across every Solding market: cash-outs, winnings and open positions, minus what went in. Play money (devnet).";
export const metadata: Metadata = {
  title: "Leaderboard",
  description: DESCRIPTION,
  ...socialMeta({ title: "Solding leaderboard: who reads funding best", description: DESCRIPTION, path: "/leaderboard" }),
};

export default async function LeaderboardPage() {
  // Never waits more than ~4 s for the chain: shows what is counted so far, the scan goes on in the background.
  const lb: Leaderboard = await leaderboard(4000).catch(() => ({ warm: false, updatedAt: null, markets: 0, rows: [] }));
  after(() => ledgerSettled());
  const rows = lb.rows.slice(0, 100);

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Leaderboard</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Who reads funding best. Ranked by profit across every Solding market: money taken out (cash-outs and winnings) plus what open
          bets are worth now, minus what was put in. Play money (devnet).
        </p>
        <Link href="/stats" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:min-h-0">
          See live stats →
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          {lb.warm ? (
            <>
              <div className="text-lg font-semibold">No bets yet</div>
              <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">The board is empty: place the first bet and take the top spot.</p>
              <Link
                href="/#markets"
                className="mt-5 inline-flex h-10 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink"
              >
                Browse markets
              </Link>
            </>
          ) : (
            <>
              <div className="inline-flex items-center gap-2 text-lg font-semibold">
                <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-mint motion-reduce:animate-none" />
                Warming up…
              </div>
              <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
                We&apos;re counting every bet on every market. This takes up to a minute after a quiet spell; the page refreshes by itself.
              </p>
            </>
          )}
        </div>
      ) : (
        <LeaderboardTable rows={rows} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
        <span className="font-mono uppercase tracking-wider">
          {lb.markets} market{lb.markets === 1 ? "" : "s"} counted
          {!lb.warm && rows.length > 0 && " · still counting some recent bets…"}
        </span>
        <span>Market maker and Solding&apos;s own accounts are excluded. Names are generated from each account address.</span>
      </div>
      {!lb.warm && <WarmingRefresher />}
    </div>
  );
}
