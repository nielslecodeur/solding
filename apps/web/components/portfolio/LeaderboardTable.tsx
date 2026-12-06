"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useTrader } from "@/components/Providers";
import { explorerAddress } from "@/lib/constants";
import { usd } from "@/lib/format";
import { nickname, shortAddr } from "@/lib/positions";
import type { LeaderRow } from "@/lib/leaderboard";

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${usd(Math.abs(x), 2)}`;
const RANK_STYLE = [
  "bg-amber-400 text-amber-950",
  "bg-zinc-300 text-zinc-800 dark:bg-zinc-400",
  "bg-orange-300 text-orange-950",
];

export function LeaderboardTable({ rows }: { rows: LeaderRow[] }) {
  const { address } = useTrader();
  const mine = address ? rows.findIndex((r) => r.address === address) : -1;
  return (
    <div className="space-y-3">
      {address && mine < 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <span>
            You&apos;re <b>{nickname(address)}</b>. Not on the board yet: place a bet to join.
          </span>
          <Link href="/#markets" className="font-semibold text-brand-600 hover:underline dark:text-brand-400">
            Browse markets →
          </Link>
        </div>
      )}
      {mine >= 0 && (
        <div className="text-sm text-zinc-600 dark:text-zinc-400">
          You&apos;re <b>#{mine + 1}</b> of {rows.length} as <b>{nickname(address!)}</b>.
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="num w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
              <th className="px-4 py-2.5 font-medium">#</th>
              <th className="px-2 py-2.5 font-medium">Trader</th>
              <th className="px-2 py-2.5 text-right font-medium">Bets</th>
              <th className="hidden px-2 py-2.5 text-right font-medium sm:table-cell" title="Finished bets: won / lost">
                Won / lost
              </th>
              <th className="hidden px-2 py-2.5 text-right font-medium sm:table-cell">Put in</th>
              <th className="px-4 py-2.5 text-right font-medium">Profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {rows.map((r, i) => {
              const you = r.address === address;
              return (
                <tr key={r.address} className={you ? "bg-brand-50 dark:bg-brand-500/10" : undefined}>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${RANK_STYLE[i] ?? "text-zinc-500"}`}
                    >
                      {i + 1}
                    </span>
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="font-medium">
                      {nickname(r.address)}
                      {you && <span className="ml-2 rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">you</span>}
                    </div>
                    <a href={explorerAddress(r.address)} target="_blank" rel="noreferrer" className="font-mono text-xs text-zinc-500 hover:underline">
                      {shortAddr(r.address)}
                    </a>
                  </td>
                  <td className="px-2 py-2.5 text-right">{r.bets}</td>
                  <td className="hidden px-2 py-2.5 text-right text-zinc-600 sm:table-cell dark:text-zinc-400">
                    {r.won} / {r.lost}
                  </td>
                  <td className="hidden px-2 py-2.5 text-right text-zinc-600 sm:table-cell dark:text-zinc-400">{usd(r.staked, 0)}</td>
                  <td
                    className={`px-4 py-2.5 text-right font-semibold ${
                      Math.abs(r.pnl) < 0.005 ? "" : r.pnl > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {signed(r.pnl)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** While the server is still counting, re-render the page every 8 s (up to ~2 min). */
export function WarmingRefresher() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      if (++n > 15) return clearInterval(t);
      if (document.visibilityState === "visible") router.refresh();
    }, 8000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
