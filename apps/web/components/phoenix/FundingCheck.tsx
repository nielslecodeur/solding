"use client";

// "Your Phoenix funding": reads a trader's real Phoenix perps (mainnet, read-only, via /api/phoenix/trader/[wallet])
// and turns it into a funding bill + a one-click hedge on the matching Solding market (devnet, play money).
// Contract (keep stable): export function FundingCheck({ compact }: { compact?: boolean })
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { PhoenixPosition, PhoenixTrader } from "@/lib/phoenix/trader";
import { BASELINE_APR, SIDE_HEDGE, apr, compactUsd, perp, shortHash, strikeApr, usd } from "@/lib/format";
import { PROTECTION, hedgeSize, pickHedgeMarket, type HedgeMarket } from "@/components/HedgeCalculator";
import { LocalTime } from "@/components/LocalTime";
import { useTrader } from "@/components/Providers";

// Real, active Phoenix traders (mainnet), found on 2026-12-06 by resolving the signers of recent
// GET /v1/trades/SOL/fills transactions and checking GET /v1/trader/state/{wallet}. Positions move; the card
// handles "no open position" gracefully. Public on-chain data, read-only.
const SAMPLE_TRADERS = [
  "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH", // large multi-market book: long ~1.1k SOL-PERP, short BTC-PERP, …
  "2RfUSqh5tRy6z2nh9h2BLkiL6VhH1tXVmgcgiF4rcw4u", // small long, ~4 SOL-PERP
  "4ucvWYXKPL8cvryzbVfSkhypqb9jotP5fFsyxeYT7KyH", // short ~5 SOL-PERP (receives funding)
];

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface Payload {
  trader: PhoenixTrader;
  markets: HedgeMarket[];
}
type Load = { status: "idle" } | { status: "loading"; wallet: string } | { status: "ok"; wallet: string; data: Payload } | { status: "error"; wallet: string; error: string };

const BTN_PRIMARY =
  "inline-flex h-10 items-center justify-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";
const BTN_SECONDARY =
  "inline-flex h-10 items-center justify-center rounded-xl border border-line-strong px-4 text-sm font-semibold text-zinc-200 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";
const LINK = "rounded text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";

export function FundingCheck({ compact = false }: { compact?: boolean }) {
  const { address, kind } = useTrader();
  const connected = kind === "wallet" ? address : null; // a practice (burner) account has no Phoenix history
  const [manual, setManual] = useState<string | null>(null);
  const [sample, setSample] = useState(-1);
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const wallet = manual ?? connected;

  // Deep link: /hedge?wallet=<pubkey> (the compact card links there). Read once, client-only.
  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get("wallet");
    if (w && BASE58.test(w)) setManual(w);
  }, []);

  useEffect(() => {
    if (!wallet) return setLoad({ status: "idle" });
    const ctl = new AbortController();
    setLoad({ status: "loading", wallet });
    fetch(`/api/phoenix/trader/${wallet}`, { signal: ctl.signal })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.trader) throw new Error(j?.error ?? "Couldn't read Phoenix right now. Try again in a minute.");
        setLoad({ status: "ok", wallet, data: j as Payload });
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setLoad({ status: "error", wallet, error: e instanceof Error ? e.message : String(e) });
      });
    return () => ctl.abort();
  }, [wallet]);

  const trySample = useCallback(() => {
    const i = (sample + 1) % SAMPLE_TRADERS.length;
    setSample(i);
    setManual(SAMPLE_TRADERS[i]);
  }, [sample]);

  const source = manual ? (SAMPLE_TRADERS.includes(manual) ? "sample" : "pasted") : "connected";
  const reset = () => {
    setManual(null);
    setSample(-1);
  };

  if (compact) return <Compact load={load} wallet={wallet} source={source} onWallet={setManual} onSample={trySample} />;

  return (
    <section className="card relative overflow-hidden p-5 sm:p-6" data-testid="funding-check">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="label-mono">Your Phoenix funding</div>
        {wallet && (
          <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-500">
            <span title={wallet}>
              {shortHash(wallet, 4)} · {source === "connected" ? "your wallet" : source === "sample" ? "real Phoenix trader" : "pasted"}
            </span>
            {manual && connected && (
              <button onClick={reset} className={LINK}>
                use my wallet
              </button>
            )}
            {manual && !connected && (
              <button onClick={reset} className={LINK}>
                clear
              </button>
            )}
          </div>
        )}
      </div>

      {!wallet && (
        <div className="mt-3 max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">How much funding is your Phoenix perp costing you?</h2>
          <p className="mt-2 text-sm text-zinc-400">
            Connect Solflare (or any Solana wallet) or paste a Phoenix wallet. We read your open perps on Phoenix mainnet (read-only, nothing to
            sign) and show what funding cost you, what the next 24h may cost, and how to lock it.
          </p>
          <WalletForm onWallet={setManual} onSample={trySample} className="mt-4" />
        </div>
      )}

      {load.status === "loading" && <Skeleton />}
      {load.status === "error" && <ErrorLine message={load.error} onSample={trySample} />}
      {load.status === "ok" && <Full data={load.data} onSample={trySample} />}

      {wallet && (
        <details className="group mt-5 border-t border-line pt-3 text-xs text-zinc-500">
          <summary className="label-mono flex min-h-11 cursor-pointer select-none list-none items-center gap-1 hover:text-zinc-300 sm:block sm:min-h-0 [&::-webkit-details-marker]:hidden">
            <span className="inline-block transition-transform group-open:rotate-90">›</span> Check another wallet
          </summary>
          <WalletForm onWallet={setManual} onSample={trySample} className="mt-3" />
        </details>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------

function Full({ data, onSample }: { data: Payload; onSample: () => void }) {
  const { trader: t, markets } = data;
  if (!t.hasAccount) return <Empty text="This wallet has no Phoenix trader account yet." onSample={onSample} />;
  const p = featured(t);
  if (!p)
    return (
      <Empty
        text={`No open perp on Phoenix right now.${t.totals.funding7dUsd ? ` Net funding over the last 7 days: ${signedUsd(t.totals.funding7dUsd)}.` : ""}`}
        onSample={onSample}
      />
    );
  const h = hedgeFor(p, markets);
  return (
    <div className="mt-3 space-y-5">
      <Story p={p} />
      {h ? <HedgeBox p={p} h={h} /> : <NoHedge p={p} />}
      {t.positions.length > 1 && <PositionsTable t={t} />}
      <p className="font-mono text-[11px] text-zinc-500">
        Live from Phoenix mainnet, read-only · refreshed every minute
        {!t.history.complete && " · 7-day funding covers only the most recent rows (very active account)"}
      </p>
    </div>
  );
}

function Story({ p }: { p: PhoenixPosition }) {
  const long = p.side === "long";
  // Funding while on today's side; when the trader flipped this week the net (both sides) is given next to it.
  const f7 = p.funding7dSameSideUsd;
  const was = long ? "short" : "long";
  const now = p.next24h.atCurrentUsd;
  const stress = p.next24h.stressUsd;
  return (
    <div>
      <h2 className="text-2xl font-semibold leading-snug tracking-tight sm:text-3xl" data-testid="funding-story">
        You&apos;re <span className={long ? "text-yes" : "text-no"}>{long ? "LONG" : "SHORT"}</span> {fmtSize(p.size)} {p.perp} on Phoenix
        <span className="num text-zinc-500"> ({compactUsd(p.notionalUsd)})</span>.{" "}
        {f7 !== 0 && p.flipped7d && <>As a {p.side}, </>}
        {f7 < 0 ? (
          <>
            {p.flipped7d ? "you" : "You"} paid <span className="num text-no">{usd(-f7, 2)}</span> funding in 7 days.
          </>
        ) : f7 > 0 ? (
          <>
            {p.flipped7d ? "you" : "You"} earned <span className="num text-mint">{usd(f7, 2)}</span> funding in 7 days.
          </>
        ) : (
          <>No funding settled on it in the last 7 days.</>
        )}
      </h2>
      {p.flipped7d && (
        <p className="num mt-1 text-sm text-zinc-500" data-testid="funding-net-note">
          You were also {was} {p.perp} this week: net <span className="whitespace-nowrap">{signedUsd(p.funding7dUsd)}</span> over 7 days, counting both sides.
        </p>
      )}
      <p className="num mt-2 text-base text-zinc-300 sm:text-lg">
        Next 24h:{" "}
        {long || now < 0 ? (
          <>
            ~<b className="font-semibold text-white">{usd(Math.abs(now), 2)}</b> {now < 0 ? "to pay" : "to earn"} at today&apos;s rate
            {p.fundingApr !== null && <span className="text-zinc-500"> ({apr(p.fundingApr)})</span>}, up to ~
            <b className="font-semibold text-no">{usd(Math.abs(stress), 2)}</b> if funding runs {long ? "hot" : "deeper negative"}
            <span className="text-zinc-500"> ({apr(p.next24h.stressApr, 1)})</span>.
          </>
        ) : (
          <>
            ~<b className="font-semibold text-mint">{usd(now, 2)}</b> of carry at today&apos;s rate
            {p.fundingApr !== null && <span className="text-zinc-500"> ({apr(p.fundingApr)})</span>}. If funding flips negative
            <span className="text-zinc-500"> ({apr(p.next24h.stressApr, 1)})</span>, you&apos;d pay ~<b className="font-semibold text-no">{usd(Math.abs(stress), 2)}</b>{" "}
            instead.
          </>
        )}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
        Funding = the fee longs pay shorts every hour on Phoenix (shorts pay longs when it&apos;s negative). APR = that hourly rate × 8,760. Calm
        markets sit at the {strikeApr(BASELINE_APR)} baseline; {long ? "a squeeze pushes it up and your bill with it" : "a sell-off drags it down and your carry with it"}.
      </p>
    </div>
  );
}

interface Hedge {
  market: HedgeMarket;
  side: "YES" | "NO";
  shares: number;
  cost: number;
  amount: number;
  href: string;
}

function hedgeFor(p: PhoenixPosition, markets: HedgeMarket[]): Hedge | null {
  if (!p.asset) return null;
  const prot = PROTECTION[p.side];
  const market = pickHedgeMarket(markets, "phoenix", p.asset, prot.strike, 24);
  if (!market) return null;
  const { shares, cost } = hedgeSize(p.notionalUsd, market.strikeApr, market.windowHours, market.yesPrice, prot.side);
  const amount = Math.max(1, Math.ceil(cost));
  return { market, side: prot.side, shares, cost, amount, href: `/market/${market.id}?side=${prot.side}&amount=${amount}#trade` };
}

function HedgeBox({ p, h }: { p: PhoenixPosition; h: Hedge }) {
  const yes = h.side === "YES";
  const title = `${perp(h.market.asset)} funding > ${strikeApr(h.market.strikeApr)} · ${h.market.windowHours}h`;
  return (
    <div className={`rounded-2xl border p-4 sm:p-5 ${yes ? "border-yes/30 bg-yes/[0.04]" : "border-no-mark/40 bg-no-mark/[0.06]"}`}>
      <div className="label-mono">
        Lock it · <span className={yes ? "text-yes" : "text-no"}>{h.side}</span> {yes ? SIDE_HEDGE.yes : SIDE_HEDGE.no}
      </div>
      <p className="mt-2 text-[15px] leading-7 text-zinc-300">
        {p.side === "long" ? "Longs pay funding, so protect with " : "Shorts and carry earn funding, so protect with "}
        <b className={yes ? "text-yes" : "text-no"}>{h.side}</b> on “{title}”: <b className="num text-white">{h.shares.toFixed(2)} shares</b> for ~
        <b className="num text-white">{usd(h.cost, 2)}</b> pay <b className="num text-mint">{usd(h.shares, 2)}</b>{" "}
        {yes
          ? `if ${p.perp} funding averages above ${strikeApr(h.market.strikeApr)}: a refund of ${h.market.windowHours}h of your funding at that rate.`
          : `if ${p.perp} funding averages ${strikeApr(h.market.strikeApr)} or less: it replaces the carry you were counting on.`}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link href={h.href} className={BTN_PRIMARY} data-testid="funding-hedge-cta">
          Protect with {h.side} for {usd(h.amount)} →
        </Link>
        <span className="font-mono text-[11px] text-zinc-500">
          window starts <LocalTime ts={h.market.windowStart} /> · sized on your {compactUsd(p.notionalUsd)} notional · play money (devnet)
        </span>
      </div>
    </div>
  );
}

function NoHedge({ p }: { p: PhoenixPosition }) {
  return (
    <div className="rounded-2xl border border-line bg-surface-2 p-4 text-sm text-zinc-400">
      {p.asset
        ? `No open ${p.perp} funding market right now: the keeper lists new 6h and 24h windows as they come up.`
        : `Solding covers SOL-PERP, BTC-PERP and ETH-PERP funding for now, so ${p.perp} can't be hedged here yet.`}{" "}
      <Link href={`/hedge?side=${p.side}`} className={LINK}>
        Size a hedge by hand →
      </Link>
    </div>
  );
}

function PositionsTable({ t }: { t: PhoenixTrader }) {
  const rows = t.positions.slice(0, 10);
  // Phones: each row is a small 2-column card with labels; sm+: a normal table.
  const TD = "block px-4 py-0.5 sm:table-cell sm:py-2";
  return (
    <div className="rounded-2xl border border-line sm:overflow-x-auto">
      <table className="num block w-full text-sm sm:table sm:min-w-[640px]">
        <thead className="hidden sm:table-header-group">
          <tr className="label-mono border-b border-line text-right">
            <th className="px-4 py-2.5 text-left font-medium">Perp</th>
            <th className="px-4 py-2.5 font-medium">Notional</th>
            <th className="px-4 py-2.5 font-medium">Entry → mark</th>
            <th className="px-4 py-2.5 font-medium">Funding APR</th>
            <th className="px-4 py-2.5 font-medium" title="Net funding over 7 days on this market, both sides if you flipped">
              Funding 7d (net)
            </th>
            <th className="px-4 py-2.5 font-medium">Next 24h</th>
          </tr>
        </thead>
        <tbody className="block divide-y divide-line sm:table-row-group">
          {rows.map((p) => (
            <tr key={p.symbol} className="grid grid-cols-2 py-2.5 text-right hover:bg-surface-2 sm:table-row sm:py-0">
              <td className={`${TD} col-span-2 text-left`}>
                <span className={`font-mono text-[11px] font-semibold uppercase ${p.side === "long" ? "text-yes" : "text-no"}`}>{p.side}</span>{" "}
                <span className="text-zinc-100">{p.perp}</span> <span className="text-zinc-500">{fmtSize(p.size)}</span>
              </td>
              <td className={`${TD} text-left text-zinc-300 sm:text-right`}>
                <CellLabel>Notional</CellLabel>
                {compactUsd(p.notionalUsd)}
              </td>
              <td className="hidden px-4 py-2 text-zinc-500 sm:table-cell">
                {p.entryPrice ? fmtPrice(p.entryPrice) : "—"} → {p.markPrice ? fmtPrice(p.markPrice) : "—"}
              </td>
              <td className={`${TD} text-zinc-300`}>
                <CellLabel>Funding APR</CellLabel>
                {p.fundingApr === null ? "—" : apr(p.fundingApr, 1)}
              </td>
              <td className={`${TD} text-left sm:text-right ${p.funding7dUsd < 0 ? "text-no" : "text-zinc-300"}`}>
                <CellLabel>Funding 7d, net</CellLabel>
                {signedUsd(p.funding7dUsd)}
                {p.flipped7d && <span className="block text-[11px] text-zinc-500">incl. past {p.side === "long" ? "short" : "long"}</span>}
              </td>
              <td className={`${TD} ${p.next24h.atCurrentUsd < 0 ? "text-no" : "text-mint"}`}>
                <CellLabel>Next 24h</CellLabel>
                {signedUsd(p.next24h.atCurrentUsd)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="block sm:table-footer-group">
          <tr className="grid grid-cols-2 border-t border-line py-2.5 text-right text-zinc-200 sm:table-row sm:py-0">
            <td className={`${TD} col-span-2 text-left text-xs text-zinc-500 sm:py-2.5`}>
              All {t.positions.length} open perps{t.positions.length > rows.length ? ` (top ${rows.length} shown)` : ""}
            </td>
            <td className={`${TD} text-left sm:py-2.5 sm:text-right`}>
              <CellLabel>Notional</CellLabel>
              {compactUsd(t.totals.notionalUsd)}
            </td>
            <td className="hidden sm:table-cell" />
            <td className="hidden sm:table-cell" />
            <td className={`${TD} sm:py-2.5 ${t.totals.funding7dUsd < 0 ? "text-no" : ""}`} title="All markets, closed positions included">
              <CellLabel>Funding 7d, all markets</CellLabel>
              {signedUsd(t.totals.funding7dUsd)}
            </td>
            <td className={`${TD} col-span-2 sm:py-2.5 ${t.totals.next24hUsd < 0 ? "text-no" : "text-mint"}`}>
              <CellLabel>Next 24h</CellLabel>
              {signedUsd(t.totals.next24hUsd)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Column name shown inside a cell on phones only (the table header is hidden there). */
function CellLabel({ children }: { children: ReactNode }) {
  return <span className="label-mono block sm:hidden">{children}</span>;
}

// ---------- compact (home page) ----------

function Compact({
  load,
  wallet,
  source,
  onWallet,
  onSample,
}: {
  load: Load;
  wallet: string | null;
  source: string;
  onWallet: (w: string) => void;
  onSample: () => void;
}) {
  let body: ReactNode;
  if (!wallet || load.status === "idle") {
    body = (
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="text-sm text-zinc-300">
          <b className="text-white">Trade perps on Phoenix?</b> See what funding costs you and lock it.
        </div>
        <WalletForm onWallet={onWallet} onSample={onSample} compact />
      </div>
    );
  } else if (load.status === "loading") {
    body = <div className="h-10 animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" aria-label="Reading Phoenix…" />;
  } else if (load.status === "error") {
    body = <ErrorLine message={load.error} onSample={onSample} compact />;
  } else {
    const t = load.data.trader;
    const p = t.hasAccount ? featured(t) : null;
    const h = p ? hedgeFor(p, load.data.markets) : null;
    body = (
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="num text-sm text-zinc-300" data-testid="funding-story">
          {!t.hasAccount ? (
            "This wallet has no Phoenix trader account yet."
          ) : !p ? (
            "No open perp on Phoenix right now."
          ) : (
            <>
              <span className={`font-mono text-xs font-semibold ${p.side === "long" ? "text-yes" : "text-no"}`}>{p.side.toUpperCase()}</span>{" "}
              <b className="text-white">
                {fmtSize(p.size)} {p.perp}
              </b>
              <span className="text-zinc-500"> · </span>
              {p.funding7dSameSideUsd < 0 ? (
                <>
                  paid <b className="text-no">{usd(-p.funding7dSameSideUsd, 2)}</b> funding in 7d
                </>
              ) : (
                <>
                  earned <b className="text-mint">{usd(p.funding7dSameSideUsd, 2)}</b> funding in 7d
                </>
              )}
              {p.flipped7d && <span className="text-zinc-500"> as a {p.side} (net {signedUsd(p.funding7dUsd)} incl. past {p.side === "long" ? "shorts" : "longs"})</span>}
              <span className="text-zinc-500"> · </span>
              next 24h ~{usd(Math.abs(p.next24h.atCurrentUsd), 2)} {p.next24h.atCurrentUsd < 0 ? "to pay" : "to earn"}
              <span className="ml-2 font-mono text-[11px] text-zinc-500">
                {shortHash(load.wallet, 4)}
                {source === "sample" ? " · real trader" : ""}
              </span>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {h && (
            <Link href={h.href} className={BTN_PRIMARY} data-testid="funding-hedge-cta">
              Protect with {h.side} · {usd(h.amount)} →
            </Link>
          )}
          <Link href={`/hedge?wallet=${load.wallet}`} className={h ? LINK + " text-sm" : BTN_SECONDARY}>
            {h ? "Details" : "My funding →"}
          </Link>
          {!p && (
            <button onClick={onSample} className={LINK + " text-sm"}>
              Try a real trader
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <section className="card p-4 sm:px-5" data-testid="funding-check" data-compact="1">
      <div className="label-mono mb-2">Your Phoenix funding</div>
      {body}
    </section>
  );
}

// ---------- small parts ----------

function WalletForm({ onWallet, onSample, compact, className = "" }: { onWallet: (w: string) => void; onSample: () => void; compact?: boolean; className?: string }) {
  const [value, setValue] = useState("");
  const [bad, setBad] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const w = value.trim();
    if (!BASE58.test(w)) return setBad(true);
    setBad(false);
    onWallet(w);
  };
  return (
    <form onSubmit={submit} className={`flex flex-col gap-2 sm:flex-row sm:items-center ${className}`}>
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setBad(false);
        }}
        placeholder="Paste a Phoenix wallet"
        aria-label="Phoenix wallet address"
        aria-invalid={bad}
        spellCheck={false}
        className={`h-10 min-w-0 rounded-xl border bg-surface-2 px-3 font-mono text-sm text-zinc-100 outline-none transition-colors placeholder:font-sans placeholder:text-zinc-500 focus:border-brand-400 focus:ring-1 focus:ring-brand-400 ${
          bad ? "border-no-mark" : "border-line"
        } ${compact ? "sm:w-72" : "sm:flex-1"}`}
      />
      <button type="submit" className={BTN_SECONDARY}>
        Check
      </button>
      <button type="button" onClick={onSample} className={BTN_PRIMARY}>
        Try with a real Phoenix trader
      </button>
      {bad && <span className="text-xs text-no">That doesn&apos;t look like a Solana address.</span>}
    </form>
  );
}

function Skeleton() {
  return (
    <div className="mt-4 space-y-3 motion-safe:animate-pulse" aria-label="Reading Phoenix…">
      <div className="h-8 w-3/4 rounded-lg bg-surface-2" />
      <div className="h-5 w-1/2 rounded-lg bg-surface-2" />
      <div className="h-24 rounded-2xl bg-surface-2" />
    </div>
  );
}

function ErrorLine({ message, onSample, compact }: { message: string; onSample: () => void; compact?: boolean }) {
  return (
    <div className={`${compact ? "" : "mt-4 "}flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2.5 text-sm text-amber-200`}>
      <span>{message}</span>
      <button onClick={onSample} className={LINK}>
        Try a real trader instead
      </button>
    </div>
  );
}

function Empty({ text, onSample }: { text: string; onSample: () => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-zinc-400">
      <span>{text}</span>
      <button onClick={onSample} className={LINK}>
        Try with a real Phoenix trader →
      </button>
    </div>
  );
}

/** The position to talk about: the biggest one Solding can hedge (SOL/BTC/ETH-PERP), else the biggest overall. */
function featured(t: PhoenixTrader): PhoenixPosition | null {
  return t.positions.find((p) => p.asset) ?? t.positions[0] ?? null;
}

function fmtSize(n: number): string {
  if (n >= 100) return Math.round(n).toLocaleString("en-US");
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

function fmtPrice(n: number): string {
  return n >= 1000 ? usd(n) : usd(n, 2);
}

function signedUsd(x: number): string {
  if (Math.abs(x) < 0.005) return "$0.00";
  return `${x > 0 ? "+" : "−"}${usd(Math.abs(x), 2)}`;
}
