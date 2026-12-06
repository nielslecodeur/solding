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
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";
// Top 3: mint rank chip (1st solid, 2nd/3rd outlined); everyone else a plain mono number.
const RANK_STYLE = ["bg-mint text-ink", "border border-mint/50 text-mint", "border border-mint/30 text-mint/80"];
const rank = (i: number) => String(i + 1).padStart(2, "0");

export function LeaderboardTable({ rows }: { rows: LeaderRow[] }) {
  const { address } = useTrader();
  const mine = address ? rows.findIndex((r) => r.address === address) : -1;
  return (
    <div className="space-y-3">
      {address && mine < 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-2 border-brand-500/30 bg-brand-500/5 px-4 py-3 text-sm text-zinc-300">
          <span>
            You&apos;re <b className="font-semibold text-zinc-100">{nickname(address)}</b>. Not on the board yet: place a bet to join.
          </span>
          <Link href="/#markets" className={`rounded font-semibold text-brand-400 hover:underline ${FOCUS}`}>
            Browse markets →
          </Link>
        </div>
      )}
      {mine >= 0 && (
        <div className="text-sm text-zinc-400">
          You&apos;re <b className="num font-semibold text-brand-400">#{mine + 1}</b> of {rows.length} as{" "}
          <b className="font-semibold text-zinc-100">{nickname(address!)}</b>.
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="num w-full text-sm">
          <thead>
            <tr className="label-mono border-b border-line text-left">
              <th className="px-4 py-3 font-medium sm:px-5">#</th>
              <th className="px-2 py-3 font-medium">Trader</th>
              <th className="px-2 py-3 text-right font-medium">Bets</th>
              <th className="hidden px-2 py-3 text-right font-medium sm:table-cell" title="Finished bets: won / lost">
                Won / lost
              </th>
              <th className="hidden px-2 py-3 text-right font-medium sm:table-cell">Put in</th>
              <th className="px-4 py-3 text-right font-medium sm:px-5">Profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => {
              const you = r.address === address;
              return (
                <tr
                  key={r.address}
                  className={
                    you
                      ? "bg-brand-500/10"
                      : `transition-colors hover:bg-surface-2 ${i < 3 ? "bg-mint/[0.03]" : ""}`
                  }
                >
                  {/* inset bar on the cell: box-shadow on <tr> isn't painted by every browser */}
                  <td className={`px-4 py-3.5 sm:px-5 ${you ? "shadow-[inset_3px_0_0_var(--color-brand-500)]" : ""}`}>
                    <span
                      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 font-mono text-xs font-semibold ${RANK_STYLE[i] ?? "text-zinc-500"}`}
                    >
                      {rank(i)}
                    </span>
                  </td>
                  <td className="px-2 py-3.5">
                    <div className={`font-medium ${i < 3 ? "text-white" : "text-zinc-200"}`}>
                      {nickname(r.address)}
                      {you && (
                        <span className="ml-2 rounded-full bg-brand-500 px-2 py-0.5 align-middle font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
                          you
                        </span>
                      )}
                    </div>
                    <a
                      href={explorerAddress(r.address)}
                      target="_blank"
                      rel="noreferrer"
                      className={`rounded font-mono text-xs text-zinc-500 hover:text-zinc-300 hover:underline ${FOCUS}`}
                    >
                      {shortAddr(r.address)}
                    </a>
                  </td>
                  <td className="px-2 py-3.5 text-right text-zinc-300">{r.bets}</td>
                  <td className="hidden px-2 py-3.5 text-right text-zinc-400 sm:table-cell">
                    {r.won} / {r.lost}
                  </td>
                  <td className="hidden px-2 py-3.5 text-right text-zinc-400 sm:table-cell">{usd(r.staked, 0)}</td>
                  <td
                    className={`px-4 py-3.5 text-right text-base font-semibold sm:px-5 ${
                      Math.abs(r.pnl) < 0.005 ? "text-zinc-300" : r.pnl > 0 ? "text-mint" : "text-no"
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
