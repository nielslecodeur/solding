"use client";

// "My bets": the connected account's bets on Solding markets.
// Holdings: the trader context's token balances (ONE getParsedTokenAccountsByOwner, already polled every 30 s).
// Cost basis + past bets: /api/ledger (server-side, cached scan of each market's transactions).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTrader } from "@/components/Providers";
import { LocalTime } from "@/components/LocalTime";
import { OnboardingNotice, PracticeStart } from "@/components/onboarding/PracticeStart";
import { MIN_SOL, MIN_USDC } from "@/lib/onboarding";
import { Badge } from "@/components/ui";
import { SideTag } from "@/components/portfolio/SideTag";
import { explorerTx } from "@/lib/constants";
import { plainQuestion, usd } from "@/lib/format";
import { buildBets, nickname, sharePath, shareText, sideMeans, xIntentUrl, type BetMarket, type BetRow, type LedgerResponse } from "@/lib/positions";
import { friendlyTradeError, redeem } from "@/lib/trade";

const money = (x: number) => usd(x, 2);
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${usd(Math.abs(x), 2)}`;
// Gains mint, losses fuchsia; the sign is always printed too (never color alone).
const pnlColor = (x: number | null) => (x === null || Math.abs(x) < 0.005 ? "" : x > 0 ? "text-mint" : "text-no");
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";
const BTN_PRIMARY = `inline-flex h-10 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-60 ${FOCUS}`;
const BTN_OUTLINE = `inline-flex h-10 items-center rounded-xl border border-line-strong px-4 text-sm font-semibold text-zinc-100 transition-colors hover:bg-surface-2 ${FOCUS}`;

/**
 * Empty or half-set-up account ($0 play money, or no fee credit): say so and offer the fix right here. Practice
 * account: re-runs the one-click setup (Spark's faucet, else Solding's fallback, + fee credit). Wallet: top-up.
 */
function AddMoney() {
  const { kind, portfolio, onboarding, topUp, busy, fundingLog } = useTrader();
  const notice = kind === "burner" && onboarding.phase === "done" ? onboarding.notice : null;
  if (!portfolio) return null;
  const noMoney = portfolio.usdc < MIN_USDC;
  const noFees = portfolio.sol < MIN_SOL;
  if (!noMoney && !noFees) return notice ? <OnboardingNotice text={notice} /> : null;
  const settingUp = kind === "burner" && (onboarding.phase === "running" || onboarding.phase === "error");
  const title = noMoney && noFees ? "Setup didn't finish" : noMoney ? "No play money left" : "Fee credit missing";
  const text =
    noMoney && noFees
      ? "Your account has no play money and no fee credit yet, so it can't open a position. Finish the setup: it's free and takes a few seconds."
      : noMoney
        ? "Add free play money to open new positions."
        : "Your account needs a little fee credit (free) before it can trade.";
  return (
    <div className="card p-5" data-testid="portfolio-add-money">
      {!settingUp && (
        <>
          <div className="font-semibold text-white">{title}</div>
          <p className="mt-1 text-sm text-zinc-400">{text}</p>
        </>
      )}
      {kind === "burner" ? (
        <div className={`max-w-sm ${settingUp ? "" : "mt-4"}`}>
          <PracticeStart label={noMoney ? (noFees ? "Finish setup: add practice money" : "Add practice money") : "Add fee credit"} />
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          <button onClick={() => topUp({ musdc: noMoney, sol: noFees })} disabled={busy} className={BTN_PRIMARY}>
            {busy ? "Adding…" : noMoney ? "Get free play money" : "Get free fee credit"}
          </button>
          {fundingLog.length > 0 && (
            <ul className="space-y-0.5 text-xs">
              {fundingLog.map((l) => (
                <li key={l.kind} className={l.ok ? "text-mint" : "text-amber-300"}>
                  {l.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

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
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
            Start a practice account in one click (no wallet needed) and get free play money to hedge or trade with. Your positions will show up here.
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
      {/* "Prize pool" style totals: big numbers, mono labels, a mint dot-matrix frame around the card. */}
      <div className="relative rounded-[1.25rem] p-1.5">
        <div aria-hidden className="dot-grid mask-frame pointer-events-none absolute inset-0 rounded-[1.25rem] opacity-70" />
        <div className="card relative grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <Total
            label={kind === "burner" ? "Practice balance" : "Balance"}
            value={portfolio ? <span className="text-mint">{money(portfolio.usdc)}</span> : "…"}
            sub="play money (devnet)"
          />
          <Total
            label="Open positions worth"
            value={portfolio ? money(betsValue) : "…"}
            sub={toCollect > 0.005 ? `${money(toCollect)} of winnings to collect` : `${open.length} position${open.length === 1 ? "" : "s"} open`}
          />
          <Total
            label="Total profit / loss"
            value={known.length ? <span className={pnlColor(totalPnl)}>{signed(totalPnl)}</span> : rows.length ? "…" : money(0)}
            sub={rows.length && syncing ? "updating with your latest trades…" : "across all your positions"}
          />
        </div>
      </div>

      <AddMoney />

      {marketsError && (
        <p className="text-sm text-amber-300">Couldn&apos;t load the market list right now. Refresh in a moment.</p>
      )}
      {ledgerError && rows.length > 0 && (
        <p className="text-xs text-zinc-500">Couldn&apos;t reach the trade history right now: profit / loss will appear when it&apos;s back.</p>
      )}

      {!portfolio ? (
        <div className="card px-6 py-10 text-center font-mono text-xs uppercase tracking-wider text-zinc-500">Loading your positions…</div>
      ) : rows.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          <div className="text-lg font-semibold">No positions yet</div>
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
            Pick a market, say YES or NO on where funding goes, and follow it here. Each winning share pays $1.
          </p>
          <Link href="/#markets" className={`mt-5 ${BTN_PRIMARY}`}>
            Browse markets
          </Link>
        </div>
      ) : (
        <>
          {open.length > 0 && (
            <section className="space-y-3">
              <h2 className="label-mono">Open positions</h2>
              {open.map((r) => (
                <BetCard key={r.market.address} row={r} onChanged={loadLedger} onRefresh={refresh} />
              ))}
            </section>
          )}
          {past.length > 0 && (
            <section className="space-y-3">
              <h2 className="label-mono">Settled positions</h2>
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
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">My positions</h1>
        <p className="mt-2 text-sm text-zinc-400">
          {address ? (
            <>
              {kind === "burner" ? "Practice account" : "Wallet"} <span className="font-mono text-zinc-300">{address.slice(0, 4)}…{address.slice(-4)}</span>, on the{" "}
              <Link href="/leaderboard" className={`rounded font-medium text-brand-400 hover:underline ${FOCUS}`}>
                leaderboard
              </Link>{" "}
              as <b className="font-semibold text-zinc-100">{nickname(address)}</b>.
            </>
          ) : (
            "Every position you hold, what it's worth now, and what you can collect."
          )}
        </p>
      </div>
      {children}
    </div>
  );
}

function Total({ label, value, sub }: { label: string; value: React.ReactNode; sub: string }) {
  return (
    <div className="px-5 py-5 sm:px-6 sm:py-6">
      <div className="label-mono">{label}</div>
      <div className="num mt-2 text-4xl font-semibold tracking-tight sm:text-[2.75rem] sm:leading-none">{value}</div>
      <div className="mt-2 text-xs text-zinc-500">{sub}</div>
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
    <div className="card p-4 transition-colors hover:border-line-strong sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <SideTag side={row.side} />
            <Badge tone={STATUS_TONE[row.status]}>{row.statusText}</Badge>
            <span className="font-mono text-xs text-zinc-500">
              <LocalTime ts={s.windowStart} /> → <LocalTime ts={s.windowEnd} />
            </span>
          </div>
          <Link href={`/market/${encodeURIComponent(s.id)}`} className={`mt-2 block rounded font-medium text-zinc-100 hover:text-white hover:underline ${FOCUS}`}>
            {plainQuestion(s)}
          </Link>
          <p className="mt-1 text-sm text-zinc-400">
            You took{" "}
            <b className={row.side === "YES" ? "text-yes" : "text-no"}>{row.side}</b>:{" "}
            {s.asset} {sideMeans(row.side, s.strikeApr)}.{" "}
            {!row.closed && (
              <span className="num text-zinc-500">
                {shares.toFixed(2)} shares{other > 0.005 ? ` (+ ${other.toFixed(2)} ${row.side === "YES" ? "NO" : "YES"})` : ""}, each pays $1 if right.
              </span>
            )}
          </p>
        </div>
        <dl className="num grid grid-cols-3 gap-5 text-right">
          <div>
            <dt className="label-mono">Paid</dt>
            <dd className="mt-1 text-lg font-semibold">{row.paid === null ? "…" : money(row.paid)}</dd>
          </div>
          <div>
            <dt className="label-mono">{row.closed ? "Got back" : m.status === "resolved" ? "Pays" : "Worth now"}</dt>
            <dd className="mt-1 text-lg font-semibold">{money(row.closed ? row.received : row.value + row.received)}</dd>
          </div>
          <div>
            <dt className="label-mono">Profit</dt>
            <dd className={`mt-1 text-lg font-semibold ${pnlColor(row.pnl)}`} title={row.pnl === null ? "Updating with your latest trade…" : undefined}>
              {row.pnl === null ? "…" : signed(row.pnl)}
            </dd>
          </div>
        </dl>
      </div>

      {(row.toCollect > 0.000001 || canShare || sig || error) && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          {row.toCollect > 0.000001 && (
            <button
              onClick={collect}
              disabled={pending || !signer}
              className={BTN_PRIMARY}
            >
              {pending ? "Collecting…" : `Collect winnings (${money(row.toCollect)})`}
            </button>
          )}
          {canShare && (
            <>
              <button
                onClick={share}
                className={BTN_OUTLINE}
              >
                Share on X
              </button>
              <a
                href={row.paid === null ? undefined : sharePath({ specId: s.id, side: row.side, paid: row.paid, got })}
                target="_blank"
                rel="noreferrer"
                className={`rounded text-xs text-zinc-500 hover:text-zinc-300 hover:underline ${FOCUS}`}
              >
                See the card
              </a>
            </>
          )}
          {sig && (
            <a href={explorerTx(sig)} target="_blank" rel="noreferrer" className={`rounded font-mono text-xs text-mint hover:underline ${FOCUS}`}>
              Collected ✓ (receipt ↗)
            </a>
          )}
          {error && <span className="text-sm text-rose-300">{error}</span>}
        </div>
      )}
    </div>
  );
}
