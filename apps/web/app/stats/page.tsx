import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { socialMeta } from "@/lib/share";
import { KEEPER_AUTHORITY, MUSDC_MINT, explorerAddress } from "@/lib/constants";
import { usd, utc } from "@/lib/format";
import { SPONSOR } from "@/lib/leaderboard";
import { WarmingRefresher } from "@/components/portfolio/LeaderboardTable";
import { DailyTrades } from "./DailyTrades";
import { loadStats, statsSettled } from "./load";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const DESCRIPTION =
  "Real usage of Solding, counted from Solana devnet: traders, trades, volume, markets created and settled, practice accounts funded. Every number links to where you can check it. Play money.";
export const metadata: Metadata = {
  title: "Live stats",
  description: DESCRIPTION,
  ...socialMeta({ title: "Solding live stats: real usage, counted on-chain", description: DESCRIPTION, path: "/stats" }),
};

const FOCUS = "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";
const n = (x: number) => x.toLocaleString("en-US");

interface Verify {
  href: string;
  label: string;
}

function Tile({
  label,
  value,
  sub,
  verify,
  money,
  partial,
  testId,
}: {
  label: string;
  value: string;
  sub: React.ReactNode;
  verify: Verify;
  money?: boolean;
  /** Still counting: the number is a lower bound ("≥ 3"), or "…" while nothing is counted yet. */
  partial?: boolean;
  testId: string;
}) {
  const external = verify.href.startsWith("http");
  const shown = !partial ? value : /^\$?0$/.test(value) ? "…" : `≥ ${value}`;
  return (
    <div className="card flex min-w-0 flex-col p-4 sm:p-5" data-testid={testId}>
      <div className="label-mono">{label}</div>
      <div className={`num mt-2 text-3xl font-semibold tracking-tight sm:text-5xl ${money ? "text-mint" : "text-zinc-50"}`}>{shown}</div>
      <div className="mt-1.5 flex-1 text-xs text-zinc-400 sm:text-sm">{sub}</div>
      {external ? (
        <a href={verify.href} target="_blank" rel="noreferrer" className={`mt-4 inline-flex min-h-11 items-center text-xs font-medium text-brand-400 hover:underline sm:min-h-0 ${FOCUS}`}>
          {verify.label} ↗
        </a>
      ) : (
        <Link href={verify.href} className={`mt-4 inline-flex min-h-11 items-center text-xs font-medium text-brand-400 hover:underline sm:min-h-0 ${FOCUS}`}>
          {verify.label} →
        </Link>
      )}
    </div>
  );
}

export default async function StatsPage() {
  const { stats: s, warm, ledgerWarm, sponsorWarm, updatedAt, marketsError } = await loadStats();
  const lp = !ledgerWarm;
  after(() => statsSettled());
  // Every swap pays the market creator (the keeper) a 1 % fee in mUSDC: this one account's history lists every trade.
  const feeAccount = getAssociatedTokenAddressSync(new PublicKey(MUSDC_MINT), new PublicKey(KEEPER_AUTHORITY)).toBase58();
  const m = s.markets;
  const mk = (x: number) => (marketsError ? "—" : n(x));

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Live stats</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Real usage of Solding, counted from Solana devnet transactions since launch on Dec 5, 2026. Each number links to where you can
          check it. Amounts are play money: $ means mUSDC, a devnet test token.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs uppercase tracking-wider text-zinc-500" data-testid="stats-updated">
        <span className="pill-live">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-mint" />
          Live
        </span>
        <span className="num">{updatedAt ? `Updated ${utc(Math.floor(updatedAt / 1000))}` : "Counting…"}</span>
        <span>Recounted every minute</span>
        {!warm && <span className="text-amber-300">Still counting some recent trades… (≥ = at least)</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Tile
          testId="stat-traders"
          label="Traders"
          partial={lp}
          value={n(s.traders)}
          sub="Wallets that traded at least once. Solding's keeper and sponsor are excluded."
          verify={{ href: "/leaderboard", label: "One row each on the leaderboard" }}
        />
        <Tile
          testId="stat-trades"
          label="Trades"
          partial={lp}
          value={n(s.trades)}
          sub={
            <>
              Buys and sells of YES / NO, on {mk(m.traded)} of {mk(m.created)} markets.
              {s.claims > 0 && ` Plus ${n(s.claims)} payout${s.claims === 1 ? "" : "s"} collected.`}
            </>
          }
          verify={{ href: explorerAddress(feeAccount), label: "Every trade pays a fee to this account" }}
        />
        <Tile
          testId="stat-volume"
          label="Volume traded"
          partial={lp}
          value={usd(s.volumeUsdc)}
          money
          sub="Paid on buys plus received on sells. Play money (devnet mUSDC)."
          verify={{ href: explorerAddress(feeAccount), label: "Fee account on Solana Explorer" }}
        />
        <Tile
          testId="stat-accounts"
          label="Practice accounts funded"
          partial={!sponsorWarm}
          value={n(s.practice.accounts)}
          sub={`Wallets our sponsor sent devnet SOL for fees or play money (${n(s.practice.transfers)} transfer${s.practice.transfers === 1 ? "" : "s"}, each tagged with a memo).`}
          verify={{ href: explorerAddress(SPONSOR), label: "Sponsor on Solana Explorer" }}
        />
        <Tile
          testId="stat-created"
          label="Markets created"
          value={mk(m.created)}
          sub="SOL, BTC and ETH-PERP funding, 6h and 24h windows, listed by our keeper on Spark's pm-AMM."
          verify={{ href: explorerAddress(KEEPER_AUTHORITY), label: "Keeper on Solana Explorer" }}
        />
        <Tile
          testId="stat-settled"
          label="Markets settled"
          value={mk(m.settled)}
          sub={
            marketsError ? (
              "Market list unavailable right now."
            ) : (
              <>
                <span className="text-yes">{n(m.settledYes)} YES</span> · <span className="text-no">{n(m.settledNo)} NO</span>.{" "}
                {n(m.proofsMatching)} with a fingerprint that matches its memo on Solana.
              </>
            )
          }
          verify={{ href: "/proofs", label: "Check each settlement on Proofs" }}
        />
        <Tile
          testId="stat-open"
          label="Open now"
          value={mk(m.open)}
          sub={marketsError ? "Market list unavailable right now." : `Markets taking trades. ${n(m.awaiting)} more in their window, waiting for a result.`}
          verify={{ href: "/#markets", label: "Browse open markets" }}
        />
        <Tile
          testId="stat-days"
          label="Active days"
          partial={lp}
          value={n(s.daily.filter((d) => d.trades > 0).length)}
          sub={
            s.firstTradeTs && s.lastTradeTs
              ? `Days with at least one trade. First trade ${utc(s.firstTradeTs)}, latest ${utc(s.lastTradeTs)}.`
              : "Days with at least one trade."
          }
          verify={{ href: "#daily", label: "Trades per day below" }}
        />
      </div>

      <DailyTrades days={s.daily} />

      <div className="card p-5 text-sm text-zinc-400">
        <div className="label-mono">How we count</div>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 leading-relaxed">
          <li>
            Trades, traders and volume: every transaction on every Solding market account, read from Solana devnet (the same count as the{" "}
            <Link href="/leaderboard" className={`font-medium text-brand-400 hover:underline ${FOCUS}`}>
              leaderboard
            </Link>
            ). A trade is a YES / NO buy or sell on Spark&apos;s pm-AMM; collecting a payout is not a trade. Each trade pays a 1% fee to the keeper&apos;s mUSDC account,
            so that account&apos;s history on Solana Explorer lists every trade (next to the keeper&apos;s own liquidity moves).
          </li>
          <li>Solding&apos;s keeper (market maker, settles the markets) and sponsor never count as traders.</li>
          <li>
            Markets: pm-AMM markets whose authority is our keeper. Settled ones carry a memo with the outcome, the average and the sha256 of the
            Phoenix prints, recomputed on{" "}
            <Link href="/proofs" className={`font-medium text-brand-400 hover:underline ${FOCUS}`}>
              Proofs
            </Link>
            . The keeper&apos;s self-test markets are left out.
          </li>
          <li>
            Practice accounts: unique wallets that received a sponsor transfer tagged <code className="font-mono text-xs text-zinc-300">solding:sponsor:v1</code>{" "}
            (devnet SOL) or <code className="font-mono text-xs text-zinc-300">solding:sponsor:musdc:v1</code> (play money). Play money from Spark&apos;s
            own faucet is not in this number.
          </li>
          <li>Nothing here is estimated or rounded up. Devnet only: no real money is involved.</li>
        </ul>
      </div>
      {!warm && <WarmingRefresher />}
    </div>
  );
}
