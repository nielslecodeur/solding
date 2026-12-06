"use client";

// Trade slip: pick YES (hedges longs) / NO (hedges shorts & carry), pick an amount, read one plain sentence computed
// from the real pm-AMM quote, buy. Cash out (sell) and collect winnings (redeem) stay available. Vocabulary: docs/UX_COPY.md.
import type { MarketAccount } from "@pm-amm/sdk";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { SIDE_HEDGE, cents, prob, shortHash, utc } from "@/lib/format";
import {
  buy,
  exactQuote,
  fetchMarket,
  friendlyTradeError,
  mockBuy,
  mockQuote,
  positionIn,
  redeem,
  sell,
  type Side,
  type TradeResult,
} from "@/lib/trade";
import { explorerTx } from "@/lib/constants";
import { MIN_SOL, MIN_USDC } from "@/lib/onboarding";
import { marketState } from "@/lib/pm-amm-helpers";
import { useTrader } from "./Providers";
import { ErrorNote, PracticeStart } from "./onboarding/PracticeStart";

interface Props {
  marketId: string;
  /** pm-AMM market account; null = mocked market (trades simulated). */
  pmAmmAddress: string | null;
  yesPrice: number;
  liquidityUsdc: number;
  strikeLabel: string;
  /** Strike as a fraction (0.1095). Optional: otherwise parsed from marketId / strikeLabel. */
  strikeApr?: number;
  status: "open" | "closed" | "resolved";
  tradingEndsAt: number;
  windowEnd: number;
  resolvedOutcome: "YES" | "NO" | "INVALID" | null;
  initialSide?: Side;
  initialAmount?: number;
}

const PRESETS = [10, 50, 100];
const NORMAL_APR = 0.1095; // Phoenix's funding floor: where funding sits when the market is calm

// Shared button / chip styles (docs/DESIGN.md: purple = act, white/outlined = secondary).
const PRIMARY =
  "rounded-xl bg-brand-500 text-base font-semibold text-white shadow-[0_8px_24px_-12px_var(--color-brand-500)] transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none";
const SECONDARY =
  "rounded-lg border border-line-strong text-zinc-200 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50";
const CHIP = "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400";
const CHIP_ON = "border-brand-400 bg-brand-500/15 text-white";
const CHIP_OFF = "border-line bg-surface-2 text-zinc-300 hover:border-line-strong hover:text-white";

interface UiError {
  message: string;
  detail?: string;
  fix?: "money" | "fees";
  signature?: string;
}

export function TradePanel(props: Props) {
  const { marketId, pmAmmAddress, liquidityUsdc, strikeLabel, status, tradingEndsAt, windowEnd, resolvedOutcome, initialSide, initialAmount } = props;
  const { connection, address, kind, signer, portfolio, busy, topUp, refresh, fundingLog, onboarding, startPractice, dismissOnboarding } = useTrader();
  const router = useRouter();
  const prefilled = !!initialAmount && initialAmount > 0; // from a hedge CTA: /market/<id>?side=YES&amount=12#trade
  const init = prefilled ? Math.round(initialAmount * 100) / 100 : 50;
  const [action, setAction] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<Side>(initialSide ?? "YES");
  const [betAmount, setBetAmount] = useState(String(init));
  const [custom, setCustom] = useState(!PRESETS.includes(init));
  const customRef = useRef<HTMLInputElement>(null);
  const [sellAmount, setSellAmount] = useState("");
  const [market, setMarket] = useState<MarketAccount | null>(null);
  const [mockYes, setMockYes] = useState(props.yesPrice);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const [last, setLast] = useState<TradeResult | null>(null);
  const isMock = pmAmmAddress === null;

  const loadMarket = useCallback(async () => {
    if (!pmAmmAddress) return;
    try {
      setMarket(await fetchMarket(connection, pmAmmAddress));
    } catch (e) {
      console.warn("pm-AMM market read failed (keeping last state):", e);
    }
  }, [connection, pmAmmAddress]);

  useEffect(() => {
    loadMarket();
    if (status !== "open" || !pmAmmAddress) return;
    const t = setInterval(() => document.visibilityState === "visible" && loadMarket(), 20_000);
    return () => clearInterval(t);
  }, [loadMarket, status, pmAmmAddress]);

  const yesPrice = isMock ? mockYes : market ? marketState(market).price : props.yesPrice;
  const sidePrice = (s: Side) => (s === "YES" ? yesPrice : 1 - yesPrice);
  const pos = pmAmmAddress ? positionIn(portfolio, connection, pmAmmAddress) : { YES: 0, NO: 0 };
  const hasPos = pos.YES > 0 || pos.NO > 0;
  const amount = action === "buy" ? betAmount : sellAmount;
  const amt = Number(amount);
  const valid = Number.isFinite(amt) && amt > 0;
  const strike = strikeOf(props.strikeApr, marketId, strikeLabel);
  const hours = Math.max(1, Math.round((windowEnd - tradingEndsAt) / 3600));

  const q = isMock
    ? (() => {
        if (action !== "buy" || !valid) return null;
        const m = mockQuote(side, amt, yesPrice, liquidityUsdc);
        return { out: m.shares, fee: 0, avgPrice: m.avgPrice, newYesPrice: m.newYesPrice };
      })()
    : market && valid
      ? exactQuote(market, action, side, amt)
      : null;

  const run = async (fn: () => Promise<TradeResult>) => {
    setError(null);
    setPending(true);
    try {
      const r = await fn();
      setLast(r);
      if (r.simulated && r.side) setMockYes(q?.newYesPrice ?? yesPrice);
      if (r.action === "sell") setSellAmount("");
      await Promise.all([loadMarket(), refresh()]);
      if (!r.simulated) router.refresh(); // re-render server stats (price, volume) from chain
    } catch (e) {
      setError(friendlyTradeError(e));
    } finally {
      setPending(false);
    }
  };

  const submit = () => {
    setLast(null);
    if (!valid) return setError({ message: action === "buy" ? "Choose an amount." : "Choose how many shares to cash out." });
    if (isMock) return run(() => mockBuy(side, amt, yesPrice, liquidityUsdc));
    if (!signer || !pmAmmAddress) return;
    if (portfolio && portfolio.sol < MIN_SOL) return setError({ message: "Your account needs a little fee credit before it can trade.", fix: "fees" });
    if (action === "buy" && portfolio && amt > portfolio.usdc + 1e-9)
      return setError({
        message: `You have ${money(portfolio.usdc)} left. Pick a smaller amount.`,
        fix: portfolio.usdc < MIN_USDC ? "money" : undefined,
      });
    if (action === "sell" && amt > pos[side] + 1e-9) return setError({ message: `You only have ${pos[side].toFixed(2)} ${side} shares to cash out.` });
    return run(() => (action === "buy" ? buy(connection, signer, pmAmmAddress, side, amt) : sell(connection, signer, pmAmmAddress, side, amt)));
  };

  const doRedeem = () => signer && pmAmmAddress && run(() => redeem(connection, signer, pmAmmAddress));

  const switchAction = (a: "buy" | "sell") => {
    setAction(a);
    setError(null);
    if (a === "sell") {
      const s = pos[side] > 0 ? side : pos.YES > 0 ? "YES" : "NO";
      setSide(s);
      setSellAmount(pos[s] > 0 ? String(floor6(pos[s])) : "");
    }
  };

  const pickSide = (s: Side) => {
    setSide(s);
    setError(null);
    if (action === "sell") setSellAmount(pos[s] > 0 ? String(floor6(pos[s])) : "");
  };

  // ---------- closed / resolved ----------
  if (status !== "open") {
    const won = resolvedOutcome === "YES" || resolvedOutcome === "NO" ? pos[resolvedOutcome] : 0;
    return (
      <div className="card p-5">
        {status === "resolved" ? (
          <>
            <div className="label-mono">Result</div>
            <div className={`mt-2 text-5xl font-semibold tracking-tight ${resolvedOutcome === "YES" ? "text-yes" : "text-no"}`}>{resolvedOutcome ?? "—"}</div>
            <p className="mt-2 text-sm text-zinc-400">
              Each {resolvedOutcome} share pays $1. The other side pays nothing.
            </p>
            {hasPos && (
              <p className={`mt-3 text-sm font-medium ${won > 0 ? "text-mint" : "text-zinc-300"}`}>
                {won > 0 ? `Your position paid ${money(won)}.` : "Your position didn't pay out this time."}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="label-mono">Trading is closed</div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              Funding is being averaged over the {hours} hours until <LocalTime ts={windowEnd} />. The result comes in a few minutes after that.
            </p>
          </>
        )}
        {address && pmAmmAddress && hasPos && <PositionLine pos={pos} />}
        {status === "resolved" && hasPos && signer && (
          <button
            onClick={doRedeem}
            disabled={pending}
            className={`mt-4 h-12 w-full ${PRIMARY}`}
          >
            {pending ? "Collecting…" : won > 0 ? `Collect winnings (${money(won)})` : "Clear this position"}
          </button>
        )}
        {error && <TradeError error={error} />}
        {last && <TxLine r={last} />}
      </div>
    );
  }

  // ---------- open: bet slip ----------
  const lowSol = portfolio !== null && portfolio.sol < MIN_SOL;
  const lowUsdc = portfolio !== null && portfolio.usdc < MIN_USDC;
  const settingUp = kind !== "wallet" && (onboarding.phase === "running" || onboarding.phase === "error");
  const needsAccount = !address || settingUp;
  const shares = q?.out ?? 0;
  const profit = shares - amt;

  const sideBtn = (s: Side) => {
    const on = side === s;
    const yes = s === "YES";
    const color = on
      ? yes
        ? "border-yes bg-yes/10 ring-1 ring-yes shadow-[0_0_28px_-10px_var(--color-yes)]"
        : "border-no-mark bg-no-mark/15 ring-1 ring-no-mark shadow-[0_0_28px_-10px_var(--color-no-mark)]"
      : yes
        ? "border-line bg-surface-2 hover:border-yes/50"
        : "border-line bg-surface-2 hover:border-no-mark/60";
    const held = action === "sell";
    return (
      <button
        onClick={() => pickSide(s)}
        aria-pressed={on}
        disabled={held && pos[s] <= 0}
        className={`flex-1 rounded-xl border px-3 py-3.5 text-center transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-40 ${color}`}
        data-testid={`side-${s}`}
      >
        <div className={`text-2xl font-semibold tracking-wide ${yes ? "text-yes" : "text-no"}`}>{s}</div>
        <div className={`num mt-0.5 font-mono text-[11px] ${on ? "text-zinc-200" : "text-zinc-500"}`}>
          {held ? `you have ${pos[s].toFixed(2)}` : `${prob(sidePrice(s))} chance · ${yes ? SIDE_HEDGE.yes : SIDE_HEDGE.no}`}
        </div>
      </button>
    );
  };

  return (
    <div className="card relative p-5">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 rounded-lg bg-surface-2 p-1 text-sm">
          {(["buy", "sell"] as const).map((a) =>
            a === "sell" && !hasPos && action === "buy" ? null : (
              <button
                key={a}
                onClick={() => switchAction(a)}
                disabled={isMock && a === "sell"}
                className={`rounded-md px-3 py-1 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-40 ${
                  action === a ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                {a === "buy" ? "Buy" : "Cash out"}
              </button>
            ),
          )}
        </div>
        <span className="label-mono" title="Runs on Solana devnet, nothing real at stake">
          $ = play money
        </span>
      </div>

      <div className="label-mono mt-5">{action === "buy" ? "Pick your side" : "Which shares?"}</div>
      <div className="mt-2 flex gap-2">
        {sideBtn("YES")}
        {sideBtn("NO")}
      </div>
      {action === "buy" && (
        <p className="mt-2.5 text-xs leading-relaxed text-zinc-500">
          <SideWord s={side} /> wins if {condition(side, strike, strikeLabel)}, averaged over the {hours} hours from <LocalTime ts={tradingEndsAt} />. Trading closes then.
        </p>
      )}

      {/* amount */}
      <div className="label-mono mt-5">
        {action === "buy" ? "How much?" : "How many shares?"}
        {action === "buy" && prefilled && <span className="ml-2 normal-case tracking-normal text-zinc-500">sized from your perp position</span>}
      </div>
      {action === "buy" ? (
        <>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {PRESETS.map((p) => {
              const on = !custom && amt === p;
              return (
                <button
                  key={p}
                  onClick={() => {
                    setCustom(false);
                    setBetAmount(String(p));
                    setError(null);
                  }}
                  aria-pressed={on}
                  className={`num h-10 rounded-lg border font-mono text-sm font-semibold ${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}
                >
                  ${p}
                </button>
              );
            })}
            <button
              onClick={() => {
                setCustom(true);
                setTimeout(() => customRef.current?.focus(), 0);
              }}
              aria-pressed={custom}
              className={`h-10 rounded-lg border text-sm font-semibold ${CHIP} ${custom ? CHIP_ON : CHIP_OFF}`}
            >
              Custom
            </button>
          </div>
          {custom && (
            <div className="relative mt-2">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-semibold text-zinc-500">$</span>
              <input
                id="amt"
                ref={customRef}
                inputMode="decimal"
                aria-label="Amount in dollars (play money)"
                value={betAmount}
                onChange={(e) => {
                  setBetAmount(e.target.value.replace(/[^0-9.]/g, ""));
                  setError(null);
                }}
                className="num w-full rounded-xl border border-line bg-surface-2 py-2.5 pl-8 pr-3 font-mono text-lg font-semibold text-white outline-none transition-colors focus:border-brand-400 focus:ring-1 focus:ring-brand-400"
              />
            </div>
          )}
        </>
      ) : (
        <>
          <input
            id="amt"
            inputMode="decimal"
            aria-label="Shares to cash out"
            value={sellAmount}
            onChange={(e) => {
              setSellAmount(e.target.value.replace(/[^0-9.]/g, ""));
              setError(null);
            }}
            className="num mt-2 w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 font-mono text-lg font-semibold text-white outline-none transition-colors focus:border-brand-400 focus:ring-1 focus:ring-brand-400"
          />
          <div className="mt-2 flex gap-1.5">
            {[0.25, 0.5, 1].map((f) => (
              <button
                key={f}
                onClick={() => setSellAmount(String(floor6(pos[side] * f)))}
                className={`num h-8 flex-1 rounded-lg border font-mono text-xs font-medium ${CHIP} ${CHIP_OFF}`}
              >
                {f === 1 ? "All" : `${f * 100}%`}
              </button>
            ))}
          </div>
        </>
      )}

      {/* ticket perforation */}
      <div aria-hidden className="relative -mx-5 mt-6 border-t border-dashed border-line-strong">
        <span className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full bg-ink" />
        <span className="absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full bg-ink" />
      </div>

      {/* the sentence */}
      <div className="mt-5 text-[15px] leading-7 text-zinc-300" data-testid="bet-sentence">
        {action === "buy" ? (
          q && valid ? (
            <>
              Buy <b className="num font-semibold text-white">{money(amt)}</b> of <SideWord s={side} /> → get{" "}
              <b className="num text-3xl font-semibold leading-none tracking-tight text-mint">{money(shares)}</b> if {condition(side, strike, strikeLabel)}.
              Otherwise you lose <b className="num font-semibold text-white">{money(amt)}</b>.
            </>
          ) : (
            <span className="text-zinc-500">{valid ? "Getting the latest price…" : "Pick an amount to see the payout."}</span>
          )
        ) : q && valid ? (
          <>
            Cash out <b className="num font-semibold text-white">{amt.toFixed(2)}</b> <SideWord s={side} /> shares → get{" "}
            <b className="num text-3xl font-semibold leading-none tracking-tight text-mint">{money(q.out)}</b> now.
          </>
        ) : (
          <span className="text-zinc-500">{pos[side] > 0 ? "Choose how many shares to cash out." : `You have no ${side} shares here.`}</span>
        )}
      </div>

      {action === "buy" && (
        <dl className="num mt-4 grid grid-cols-3 gap-1.5">
          <Stat k="Potential profit" v={q && valid ? `${profit >= 0 ? "+" : "−"}${money(Math.abs(profit))}` : "—"} good />
          <Stat k="Odds" v={q && valid ? `${(shares / amt).toFixed(2)}×` : "—"} hint="What you get back per $1 if your side pays out" />
          <Stat k="Chance" v={prob(sidePrice(side))} hint="The market's current estimate (price of one share)" />
        </dl>
      )}

      {/* main action */}
      {needsAccount ? (
        <div className="mt-5">
          <PracticeStart />
        </div>
      ) : (
        <button
          onClick={submit}
          disabled={pending || !valid || (!isMock && !market)}
          className={`mt-5 h-12 w-full ${PRIMARY}`}
          data-testid="bet-button"
        >
          {pending
            ? action === "buy"
              ? "Buying…"
              : "Cashing out…"
            : action === "buy"
              ? `Buy ${side} for ${valid ? money(amt) : "$0"}`
              : `Cash out${q && valid ? ` ${money(q.out)}` : ""}`}
        </button>
      )}

      {/* account line + top-ups */}
      {address && !isMock && !settingUp && (
        <div className="num mt-3 space-y-2 text-center text-xs text-zinc-500">
          <div>
            {kind === "burner" ? (
              <>Practice balance: {portfolio ? <b className="font-mono text-mint">{money(portfolio.usdc)}</b> : "…"}</>
            ) : (
              <>
                <span className="font-mono">{shortHash(address, 4)}</span> ·{" "}
                {portfolio ? `${money(portfolio.usdc)} play money · ${portfolio.sol.toFixed(3)} SOL` : "loading balances…"}
              </>
            )}
          </div>
          {(lowSol || lowUsdc || error?.fix) &&
            (kind === "burner" ? (
              <button
                onClick={async () => {
                  setError(null);
                  await startPractice();
                }}
                disabled={busy}
                className={`px-3 py-1.5 font-medium ${SECONDARY}`}
              >
                {busy ? "Adding…" : lowUsdc || error?.fix === "money" ? "Add $1,000 practice money" : "Add fee credit"}
              </button>
            ) : (
              <div className="flex justify-center gap-2">
                {(lowUsdc || error?.fix === "money") && (
                  <button onClick={() => topUp({ musdc: true, sol: false })} disabled={busy} className={`px-2.5 py-1 ${SECONDARY}`}>
                    Get $1,000 play money
                  </button>
                )}
                {(lowSol || error?.fix === "fees") && (
                  <button onClick={() => topUp({ sol: true, musdc: false })} disabled={busy} className={`px-2.5 py-1 ${SECONDARY}`}>
                    Get devnet SOL for fees
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
      {kind === "burner" && onboarding.phase === "done" && !last && (
        <div className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-mint/20 bg-mint/[0.07] p-3 text-xs text-mint">
          <span>✓ You&apos;re all set. Your practice money is ready: pick a side and open your first position.</span>
          <button onClick={dismissOnboarding} className="opacity-60 hover:opacity-100" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      {kind === "wallet" && fundingLog.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-center text-xs">
          {fundingLog.map((f) => (
            <li key={f.kind} className={f.ok ? "text-mint" : "text-amber-300"}>
              {f.text}{" "}
              {f.signature && (
                <a href={explorerTx(f.signature)} target="_blank" rel="noreferrer" className="underline">
                  receipt
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <TradeError error={error} />}
      {last && <TxLine r={last} />}
      {address && pmAmmAddress && hasPos && <PositionLine pos={pos} />}

      <details className="group mt-5 border-t border-line pt-3 text-xs text-zinc-500">
        <summary className="label-mono cursor-pointer select-none list-none hover:text-zinc-300">
          <span className="inline-block transition-transform group-open:rotate-90">›</span> Details
        </summary>
        <dl className="num mt-3 space-y-1.5 font-mono text-[11px]">
          <Row k="Price per share" v={q ? cents(q.avgPrice) : "—"} />
          <Row k={action === "buy" ? "Shares you get" : "Shares sold"} v={q ? (action === "buy" ? q.out : amt).toFixed(2) : "—"} />
          <Row k="Fee (2 %)" v={q ? money(q.fee) : "—"} />
          <Row k="YES chance after this" v={q ? prob(q.newYesPrice) : "—"} />
          <Row k="Trading closes" v={utc(tradingEndsAt)} />
          <Row k="Averaging ends" v={utc(windowEnd)} />
        </dl>
        <p className="mt-2">
          Exact rule: each YES share pays $1 if the time-weighted average (TWAP) of the hourly funding rate over the window is strictly above{" "}
          {strikeLabel}. Otherwise each NO share pays $1 (also if there is not enough data).
        </p>
        <p className="mt-1">Priced by Spark&apos;s pm-AMM. Runs on Solana devnet with play money (mUSDC): nothing real at stake.</p>
      </details>
    </div>
  );
}

// ---------- helpers ----------

/** Strike as a fraction: explicit prop, else "gt10.95" in the market id, else "10.95%" in the label. */
function strikeOf(explicit: number | undefined, marketId: string, label: string): number | null {
  if (explicit && explicit > 0) return explicit;
  const m = /-gt([\d.]+)-/.exec(marketId) ?? /([\d.]+)\s*%/.exec(label);
  return m ? Number(m[1]) / 100 : null;
}

/** Plain condition for a side ("funding averages above the Phoenix baseline (10.95% APR)"). */
function condition(side: Side, k: number | null, label: string): string {
  const kTxt = k !== null ? `${+(k * 100).toFixed(2)}% APR` : label;
  const normal = k !== null && Math.abs(k - NORMAL_APR) < 1e-6;
  const justBelow = k !== null && !normal && k < NORMAL_APR && k >= NORMAL_APR - 0.02;
  if (normal) return side === "YES" ? `funding averages above the Phoenix baseline (${kTxt})` : `funding stays at the Phoenix baseline or lower (${kTxt} or less)`;
  if (justBelow) return side === "YES" ? `funding stays near the baseline (averages above ${kTxt})` : `funding dips below the baseline (averages ${kTxt} or less)`;
  return side === "YES" ? `funding averages above ${kTxt}` : `funding averages ${kTxt} or less`;
}

/** "$50", "$112", "$8.40", "$1,000". */
function money(x: number): string {
  const v = Math.abs(x) >= 100 ? Math.round(x) : Math.round(x * 100) / 100;
  const digits = Number.isInteger(v) ? 0 : 2;
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

const floor6 = (x: number) => Math.floor(x * 1e6) / 1e6;

/** Local time ("today 18:00", "tomorrow 00:00", "Mon 18:00") with UTC in the tooltip. */
function LocalTime({ ts }: { ts: number }) {
  const d = new Date(ts * 1000);
  const now = new Date();
  const dayDiff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const day = dayDiff === 0 ? "today" : dayDiff === 1 ? "tomorrow" : dayDiff === -1 ? "yesterday" : d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  return (
    <span title={utc(ts)} suppressHydrationWarning className="whitespace-nowrap text-zinc-300 underline decoration-zinc-600 decoration-dotted underline-offset-2">
      {day} {hm} your time
    </span>
  );
}

function SideWord({ s }: { s: Side }) {
  return <b className={`font-semibold ${s === "YES" ? "text-yes" : "text-no"}`}>{s}</b>;
}

function Stat({ k, v, good, hint }: { k: string; v: string; good?: boolean; hint?: string }) {
  return (
    <div className="rounded-lg bg-surface-2 px-2.5 py-2" title={hint}>
      <dt className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">{k}</dt>
      <dd className={`mt-1 font-mono text-sm font-semibold ${good ? "text-mint" : "text-white"}`}>{v}</dd>
    </div>
  );
}

function TradeError({ error }: { error: UiError }) {
  return (
    <div className="mt-3">
      <ErrorNote error={{ title: "That didn't work", message: error.message, detail: error.detail }}>
        {error.signature && (
          <a href={explorerTx(error.signature)} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs underline">
            Check the receipt
          </a>
        )}
      </ErrorNote>
    </div>
  );
}

function TxLine({ r }: { r: TradeResult }) {
  const what =
    r.action === "redeem"
      ? "Winnings collected."
      : r.action === "buy"
        ? `Bought ${r.expectedOut.toFixed(2)} ${r.side} shares for ${money(r.amountIn)}.`
        : `Cashed out ${r.amountIn.toFixed(2)} ${r.side} shares for ${money(r.expectedOut)}.`;
  return (
    <div className="mt-3 rounded-xl border border-mint/20 bg-mint/[0.07] p-3 text-xs text-zinc-300">
      <div className="font-semibold text-mint">
        ✓ {what}
        {r.simulated && <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-300">simulated</span>}
      </div>
      <div className="mt-1.5 flex gap-3">
        {r.simulated ? (
          <span className="text-zinc-500">demo mode: nothing was sent</span>
        ) : (
          <a href={explorerTx(r.signature)} target="_blank" rel="noreferrer" className="font-mono underline hover:text-white" data-testid="trade-tx" title={r.signature}>
            Receipt {shortHash(r.signature, 4)} ↗
          </a>
        )}
        <Link href="/portfolio" className="underline hover:text-white">
          See it in My positions →
        </Link>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{k}</dt>
      <dd className="text-zinc-200">{v}</dd>
    </div>
  );
}

function PositionLine({ pos }: { pos: { YES: number; NO: number } }) {
  const parts = (["YES", "NO"] as const).filter((s) => pos[s] > 0);
  return (
    <div className="num mt-4 border-t border-line pt-3 text-xs text-zinc-400" data-testid="position">
      Your position here:{" "}
      {parts.map((s, i) => (
        <span key={s}>
          {i > 0 && " · "}
          <b className="font-mono font-semibold text-white">
            {pos[s].toFixed(2)} <span className={s === "YES" ? "text-yes" : "text-no"}>{s}</span>
          </b>{" "}
          shares (pay {money(pos[s])} if {s} wins)
        </span>
      ))}
    </div>
  );
}
