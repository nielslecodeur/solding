import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { leaderboard, ledgerSettled, type Leaderboard } from "@/lib/leaderboard";
import { LeaderboardTable, WarmingRefresher } from "@/components/portfolio/LeaderboardTable";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = { title: "Leaderboard" };

export default async function LeaderboardPage() {
  // Never waits more than ~4 s for the chain: shows what is counted so far, the scan goes on in the background.
  const lb: Leaderboard = await leaderboard(4000).catch(() => ({ warm: false, updatedAt: null, markets: 0, rows: [] }));
  after(() => ledgerSettled());
  const rows = lb.rows.slice(0, 100);

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Leaderboard</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Who reads funding best. Ranked by profit across every Solding market: money taken out (cash-outs and winnings) plus what open
          bets are worth now, minus what was put in. Play money (devnet).
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          {lb.warm ? (
            <>
              <div className="text-lg font-semibold">No bets yet</div>
              <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600 dark:text-zinc-400">The board is empty: place the first bet and take the top spot.</p>
              <Link href="/#markets" className="mt-5 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
                Browse markets
              </Link>
            </>
          ) : (
            <>
              <div className="text-lg font-semibold">Warming up…</div>
              <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600 dark:text-zinc-400">
                We&apos;re counting every bet on every market. This takes up to a minute after a quiet spell; the page refreshes by itself.
              </p>
            </>
          )}
        </div>
      ) : (
        <LeaderboardTable rows={rows} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
        <span>
          {lb.markets} market{lb.markets === 1 ? "" : "s"} counted
          {!lb.warm && rows.length > 0 && " · still counting some recent bets…"}
        </span>
        <span>Market maker and Solding&apos;s own accounts are excluded. Names are generated from each account address.</span>
      </div>
      {!lb.warm && <WarmingRefresher />}
    </div>
  );
}
