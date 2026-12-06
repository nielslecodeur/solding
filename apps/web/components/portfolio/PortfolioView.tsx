"use client";

// "My bets": the connected account's bets on Solding markets.
// Holdings: the trader context's token balances (ONE getParsedTokenAccountsByOwner, already polled every 30 s).
// Cost basis + past bets: /api/ledger (server-side, cached scan of each market's transactions).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTrader } from "@/components/Providers";
import { LocalTime } from "@/components/LocalTime";
import { PracticeStart } from "@/components/onboarding/PracticeStart";
import { Badge } from "@/components/ui";
import { explorerTx } from "@/lib/constants";
import { plainQuestion, usd } from "@/lib/format";
import { buildBets, nickname, sharePath, shareText, sideMeans, xIntentUrl, type BetMarket, type BetRow, type LedgerResponse } from "@/lib/positions";
import { friendlyTradeError, redeem } from "@/lib/trade";

const money = (x: number) => usd(x, 2);
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${usd(Math.abs(x), 2)}`;
const pnlColor = (x: number | null) =>
  x === null || Math.abs(x) < 0.005 ? "" : x > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";

export function PortfolioView({ markets, marketsError }: { markets: BetMarket[]; marketsError: boolean }) {
  const { address, kind, portfolio, refresh } = useTrader();
  const router = useRouter();
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [ledgerError, setLedgerError] = useState(false);

  const loadLedger = useCallback(async () => {
    if (!address) return;
    try {
      const r = await fetch(`/api/ledger?owner=${address}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setLedger((await r.json()) as LedgerResponse);
      setLedgerError(false);
    } catch {
      setLedgerError(true);
    }
  }, [address]);

  const rows = useMemo(() => (portfolio ? buildBets(markets, portfolio.tokens, ledger) : []), [markets, portfolio, ledger]);
  const syncing = !ledger || !ledger.warm || rows.some((r) => r.pnl === null);

  useEffect(() => {
    setLedger(null);
    loadLedger();
  }, [loadLedger]);

  // Ledger: fast while it warms up or lags behind a fresh trade, then once a minute. Prices: page refresh each minute.
  useEffect(() => {
    if (!address) return;
    const t = setInterval(() => document.visibilityState === "visible" && loadLedger(), syncing ? 10_000 : 60_000);
    return () => clearInterval(t);
  }, [address, loadLedger, syncing]);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [router]);

  if (!address)
    return (
      <Shell>
        <div className="card px-6 py-12 text-center">
          <div className="text-lg font-semibold">No account connected yet</div>
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600 dark:text-zinc-400">
            Start a practice account in one click (no wallet needed) and get $1,000 of play money to bet with. Your bets will show up here.
          </p>
          <div className="mx-auto mt-5 max-w-sm">
            <PracticeStart />
          </div>
        </div>
      </Shell>
    );

  const open = rows.filter((r) => !r.closed);
  const past = rows.filter((r) => r.closed);
  const betsValue = open.reduce((a, r) => a + r.value, 0);
  const known = rows.filter((r) => r.pnl !== null);
  const totalPnl = known.reduce((a, r) => a + (r.pnl ?? 0), 0);
  const toCollect = rows.reduce((a, r) => a + r.toCollect, 0);

  return (
    <Shell address={address} kind={kind}>
      <div className="card grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
        <Total label={kind === "burner" ? "Practice balance" : "Balance"} value={portfolio ? money(portfolio.usdc) : "…"} sub="play money (devnet)" />
        <Total
          label="Open bets worth"
          value={portfolio ? money(betsValue) : "…"}
          sub={toCollect > 0.005 ? `${money(toCollect)} of winnings to collect` : `${open.length} bet${open.length === 1 ? "" : "s"} running`}
        />
        <Total
          label="Total profit / loss"
          value={known.length ? <span className={pnlColor(totalPnl)}>{signed(totalPnl)}</span> : rows.length ? "…" : money(0)}
          sub={rows.length && syncing ? "updating with your latest bets…" : "across all your bets"}
        />
      </div>

      {marketsError && (
        <p className="text-sm text-amber-700 dark:text-amber-400">Couldn&apos;t load the market list right now. Refresh in a moment.</p>
      )}
      {ledgerError && rows.length > 0 && (
        <p className="text-xs text-zinc-500">Couldn&apos;t reach the trade history right now: profit / loss will appear when it&apos;s back.</p>
      )}

      {!portfolio ? (
        <div className="card px-6 py-10 text-center text-sm text-zinc-500">Loading your bets…</div>
      ) : rows.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          <div className="text-lg font-semibold">No bets yet</div>
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600 dark:text-zinc-400">
            Pick a market, say YES or NO on where funding goes, and follow it here. Each winning share pays $1.
          </p>
          <Link href="/#markets" className="mt-5 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            Browse markets
          </Link>
        </div>
      ) : (
        <>
          {open.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Your bets</h2>
              {open.map((r) => (
                <BetCard key={r.market.address} row={r} onChanged={loadLedger} onRefresh={refresh} />
              ))}
            </section>
          )}
          {past.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Past bets</h2>
              {past.map((r) => (
                <BetCard key={r.market.address} row={r} onChanged={loadLedger} onRefresh={refresh} />
              ))}
            </section>
          )}
        </>
      )}
    </Shell>
  );
}

function Shell({ children, address, kind }: { children: React.ReactNode; address?: string; kind?: "wallet" | "burner" | null }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My bets</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {address ? (
            <>
              {kind === "burner" ? "Practice account" : "Wallet"} <span className="font-mono">{address.slice(0, 4)}…{address.slice(-4)}</span>, on the{" "}
              <Link href="/leaderboard" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
                leaderboard
              </Link>{" "}
              as <b>{nickname(address)}</b>.
            </>
          ) : (
            "Everything you bet on, what it's worth now, and your winnings."
          )}
        </p>
      </div>
      {children}
    </div>
  );
}

function Total({ label, value, sub }: { label: string; value: React.ReactNode; sub: string }) {
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="num mt-1 text-2xl font-semibold">{value}</div>
      <div className="mt-0.5 text-xs text-zinc-500">{sub}</div>
    </div>
  );
}

const STATUS_TONE = { live: "brand", waiting: "amber", won: "green", lost: "red" } as const;

function BetCard({ row, onChanged, onRefresh }: { row: BetRow; onChanged: () => Promise<void>; onRefresh: () => Promise<void> }) {
  const { connection, signer } = useTrader();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const m = row.market;
  const s = m.spec;
  const shares = row.side === "YES" ? row.yes : row.no;
  const other = row.side === "YES" ? row.no : row.yes;
  const got = row.received + row.value;
  const canShare = row.status === "won" && row.paid !== null && got > row.paid;

  const collect = async () => {
    if (!signer) return;
    setError(null);
    setPending(true);
    try {
      const r = await redeem(connection, signer, m.address);
      setSig(r.signature);
      await onRefresh();
      setTimeout(() => void onChanged(), 3000); // the server ledger picks the claim up on its next scan
    } catch (e) {
      setError(friendlyTradeError(e).message);
    } finally {
      setPending(false);
    }
  };

  const share = () => {
    if (row.paid === null) return;
    const url = window.location.origin + sharePath({ specId: s.id, side: row.side, paid: row.paid, got });
    window.open(xIntentUrl(shareText({ asset: s.asset, strikeApr: s.strikeApr, side: row.side, paid: row.paid, got }), url), "_blank", "noopener,noreferrer");
  };

  return (
    <div className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[row.status]}>{row.statusText}</Badge>
            <span className="text-xs text-zinc-500">
              <LocalTime ts={s.windowStart} /> → <LocalTime ts={s.windowEnd} />
            </span>
          </div>
          <Link href={`/market/${encodeURIComponent(s.id)}`} className="mt-1.5 block font-medium hover:underline">
            {plainQuestion(s)}
          </Link>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            You bet{" "}
            <b className={row.side === "YES" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>{row.side}</b>:{" "}
            {s.asset} {sideMeans(row.side, s.strikeApr)}.{" "}
            {!row.closed && (
              <span className="num text-zinc-500">
                {shares.toFixed(2)} shares{other > 0.005 ? ` (+ ${other.toFixed(2)} ${row.side === "YES" ? "NO" : "YES"})` : ""}, each pays $1 if right.
              </span>
            )}
          </p>
        </div>
        <dl className="num grid grid-cols-3 gap-4 text-right text-sm">
          <div>
            <dt className="text-xs text-zinc-500">Paid</dt>
            <dd className="font-semibold">{row.paid === null ? "…" : money(row.paid)}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">{row.closed ? "Got back" : m.status === "resolved" ? "Pays" : "Worth now"}</dt>
            <dd className="font-semibold">{money(row.closed ? row.received : row.value + row.received)}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Profit</dt>
            <dd className={`font-semibold ${pnlColor(row.pnl)}`} title={row.pnl === null ? "Updating with your latest bet…" : undefined}>
              {row.pnl === null ? "…" : signed(row.pnl)}
            </dd>
          </div>
        </dl>
      </div>

      {(row.toCollect > 0.000001 || canShare || sig || error) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
          {row.toCollect > 0.000001 && (
            <button
              onClick={collect}
              disabled={pending || !signer}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {pending ? "Collecting…" : `Collect winnings (${money(row.toCollect)})`}
            </button>
          )}
          {canShare && (
            <>
              <button
                onClick={share}
                className="rounded-lg border border-zinc-300 px-3.5 py-2 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                Share on X
              </button>
              <a
                href={row.paid === null ? undefined : sharePath({ specId: s.id, side: row.side, paid: row.paid, got })}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-zinc-500 hover:underline"
              >
                See the card
              </a>
            </>
          )}
          {sig && (
            <a href={explorerTx(sig)} target="_blank" rel="noreferrer" className="text-xs text-emerald-700 hover:underline dark:text-emerald-400">
              Collected ✓ (receipt ↗)
            </a>
          )}
          {error && <span className="text-sm text-rose-600">{error}</span>}
        </div>
      )}
    </div>
  );
}
