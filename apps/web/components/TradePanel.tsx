"use client";

// Bet slip (sports-betting style): pick YES / NO, pick an amount, read one plain sentence computed from the real
// pm-AMM quote, place the bet. Cash out (sell) and collect winnings (redeem) stay available. Vocabulary: docs/UX_COPY.md.
import type { MarketAccount } from "@pm-amm/sdk";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { cents, prob, shortHash, utc } from "@/lib/format";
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
  const init = initialAmount && initialAmount > 0 ? Math.round(initialAmount * 100) / 100 : 50;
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
    if (!valid) return setError({ message: action === "buy" ? "Choose how much you want to bet." : "Choose how many shares to cash out." });
    if (isMock) return run(() => mockBuy(side, amt, yesPrice, liquidityUsdc));
    if (!signer || !pmAmmAddress) return;
    if (portfolio && portfolio.sol < MIN_SOL) return setError({ message: "Your account needs a little fee credit before it can bet.", fix: "fees" });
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
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">Result</div>
            <div className={`mt-1 text-2xl font-bold ${resolvedOutcome === "YES" ? "text-emerald-600" : "text-rose-600"}`}>{resolvedOutcome ?? "—"}</div>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Each {resolvedOutcome} share pays $1. The other side pays nothing.
            </p>
            {hasPos && (
              <p className="mt-2 text-sm font-medium">
                {won > 0 ? `You won ${money(won)}.` : "Your bet didn't win this time."}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="text-sm font-semibold">Betting is closed</div>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Funding is being averaged over the {hours} hours until <LocalTime ts={windowEnd} />. The result comes in a few minutes after that.
            </p>
          </>
        )}
        {address && pmAmmAddress && hasPos && <PositionLine pos={pos} />}
        {status === "resolved" && hasPos && signer && (
          <button
            onClick={doRedeem}
            disabled={pending}
            className="mt-3 w-full rounded-xl bg-brand-600 py-3 text-base font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? "Collecting…" : won > 0 ? `Collect winnings (${money(won)})` : "Clear this bet"}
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
        ? "border-emerald-500 bg-emerald-500 text-white"
        : "border-rose-500 bg-rose-500 text-white"
      : yes
        ? "border-zinc-200 hover:border-emerald-400 dark:border-zinc-700"
        : "border-zinc-200 hover:border-rose-400 dark:border-zinc-700";
    const held = action === "sell";
    return (
      <button
        onClick={() => pickSide(s)}
        aria-pressed={on}
        disabled={held && pos[s] <= 0}
        className={`flex-1 rounded-xl border-2 px-3 py-3 text-center transition-colors disabled:opacity-40 ${color}`}
        data-testid={`side-${s}`}
      >
        <div className="text-xl font-bold tracking-wide">{s}</div>
        <div className={`num text-xs ${on ? "text-white/90" : "text-zinc-500"}`}>
          {held ? `you have ${pos[s].toFixed(2)}` : `${prob(sidePrice(s))} chance`}
        </div>
      </button>
    );
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 text-sm">
          {(["buy", "sell"] as const).map((a) =>
            a === "sell" && !hasPos && action === "buy" ? null : (
              <button
                key={a}
                onClick={() => switchAction(a)}
                disabled={isMock && a === "sell"}
                className={`rounded-md px-2.5 py-1 font-semibold disabled:opacity-40 ${
                  action === a ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                {a === "buy" ? "Bet" : "Cash out"}
              </button>
            ),
          )}
        </div>
        <span className="text-xs text-zinc-500" title="Runs on Solana devnet, nothing real at stake">
          $ = play money
        </span>
      </div>

      <div className="mt-3 text-sm font-medium">{action === "buy" ? "Pick your side" : "Which shares?"}</div>
      <div className="mt-2 flex gap-2">
        {sideBtn("YES")}
        {sideBtn("NO")}
      </div>
      {action === "buy" && (
        <p className="mt-2 text-xs text-zinc-500">
          <b>{side}</b> wins if {condition(side, strike, strikeLabel)}, averaged over the {hours} hours from <LocalTime ts={tradingEndsAt} />. Bets close then.
        </p>
      )}

      {/* amount */}
      <div className="mt-4 text-sm font-medium">{action === "buy" ? "How much?" : "How many shares?"}</div>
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
                  className={`num rounded-lg border py-2 text-sm font-semibold ${
                    on ? "border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-400" : "border-zinc-200 hover:border-zinc-400 dark:border-zinc-700"
                  }`}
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
              className={`rounded-lg border py-2 text-sm font-semibold ${
                custom ? "border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-400" : "border-zinc-200 hover:border-zinc-400 dark:border-zinc-700"
              }`}
            >
              Custom
            </button>
          </div>
          {custom && (
            <div className="relative mt-2">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-semibold text-zinc-400">$</span>
              <input
                id="amt"
                ref={customRef}
                inputMode="decimal"
                aria-label="Bet amount in dollars (play money)"
                value={betAmount}
                onChange={(e) => {
                  setBetAmount(e.target.value.replace(/[^0-9.]/g, ""));
                  setError(null);
                }}
                className="num w-full rounded-lg border border-zinc-300 bg-transparent py-2 pl-7 pr-3 text-lg font-semibold outline-none focus:border-brand-500 dark:border-zinc-700"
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
            className="num mt-2 w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-lg font-semibold outline-none focus:border-brand-500 dark:border-zinc-700"
          />
          <div className="mt-2 flex gap-1.5">
            {[0.25, 0.5, 1].map((f) => (
              <button
                key={f}
                onClick={() => setSellAmount(String(floor6(pos[side] * f)))}
                className="num flex-1 rounded-md bg-zinc-100 py-1 text-xs font-medium hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
              >
                {f === 1 ? "All" : `${f * 100}%`}
              </button>
            ))}
          </div>
        </>
      )}

      {/* the sentence */}
      <div className="mt-4 rounded-xl bg-zinc-50 p-3 text-sm leading-relaxed dark:bg-zinc-800/60" data-testid="bet-sentence">
        {action === "buy" ? (
          q && valid ? (
            <>
              Bet <b className="num">{money(amt)}</b> on <SideWord s={side} /> → get <b className="num text-emerald-700 dark:text-emerald-400">{money(shares)}</b> if{" "}
              {condition(side, strike, strikeLabel)}. Otherwise you lose <b className="num">{money(amt)}</b>.
            </>
          ) : (
            <span className="text-zinc-500">{valid ? "Getting the latest price…" : "Pick an amount to see what you could win."}</span>
          )
        ) : q && valid ? (
          <>
            Cash out <b className="num">{amt.toFixed(2)}</b> <SideWord s={side} /> shares → get <b className="num text-emerald-700 dark:text-emerald-400">{money(q.out)}</b> now.
          </>
        ) : (
          <span className="text-zinc-500">{pos[side] > 0 ? "Choose how many shares to cash out." : `You have no ${side} shares here.`}</span>
        )}
      </div>

      {action === "buy" && (
        <dl className="num mt-3 grid grid-cols-3 gap-2 text-center">
          <Stat k="Potential profit" v={q && valid ? `${profit >= 0 ? "+" : "−"}${money(Math.abs(profit))}` : "—"} good />
          <Stat k="Odds" v={q && valid ? `${(shares / amt).toFixed(2)}×` : "—"} hint="What you get back per $1 bet if you win" />
          <Stat k="Chance" v={prob(sidePrice(side))} hint="The market's current estimate (price of one share)" />
        </dl>
      )}

      {/* main action */}
      {needsAccount ? (
        <div className="mt-4">
          <PracticeStart />
        </div>
      ) : (
        <button
          onClick={submit}
          disabled={pending || !valid || (!isMock && !market)}
          className={`mt-4 w-full rounded-xl py-3 text-base font-semibold text-white disabled:opacity-60 ${
            side === "YES" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"
          }`}
          data-testid="bet-button"
        >
          {pending
            ? action === "buy"
              ? "Placing your bet…"
              : "Cashing out…"
            : action === "buy"
              ? `Bet ${valid ? money(amt) : "$0"} on ${side}`
              : `Cash out${q && valid ? ` ${money(q.out)}` : ""}`}
        </button>
      )}

      {/* account line + top-ups */}
      {address && !isMock && !settingUp && (
        <div className="num mt-2 space-y-1.5 text-center text-xs text-zinc-500">
          <div>
            {kind === "burner" ? (
              <>Practice balance: {portfolio ? <b className="text-zinc-700 dark:text-zinc-300">{money(portfolio.usdc)}</b> : "…"}</>
            ) : (
              <>
                {shortHash(address, 4)} · {portfolio ? `${money(portfolio.usdc)} play money · ${portfolio.sol.toFixed(3)} SOL` : "loading balances…"}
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
                className="rounded-md border border-zinc-300 px-2.5 py-1 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {busy ? "Adding…" : lowUsdc || error?.fix === "money" ? "Add $1,000 practice money" : "Add fee credit"}
              </button>
            ) : (
              <div className="flex justify-center gap-2">
                {(lowUsdc || error?.fix === "money") && (
                  <button onClick={() => topUp({ musdc: true, sol: false })} disabled={busy} className="rounded-md border border-zinc-300 px-2 py-0.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    Get $1,000 play money
                  </button>
                )}
                {(lowSol || error?.fix === "fees") && (
                  <button onClick={() => topUp({ sol: true, musdc: false })} disabled={busy} className="rounded-md border border-zinc-300 px-2 py-0.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    Get devnet SOL for fees
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
      {kind === "burner" && onboarding.phase === "done" && !last && (
        <div className="mt-2 flex items-start justify-between gap-2 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span>✓ You&apos;re all set. Your practice money is ready: pick a side and place your first bet.</span>
          <button onClick={dismissOnboarding} className="opacity-60 hover:opacity-100" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      {kind === "wallet" && fundingLog.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-center text-xs">
          {fundingLog.map((f) => (
            <li key={f.kind} className={f.ok ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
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

      <details className="mt-4 border-t border-zinc-200 pt-3 text-xs text-zinc-500 dark:border-zinc-800">
        <summary className="cursor-pointer select-none font-medium">Details</summary>
        <dl className="num mt-2 space-y-1">
          <Row k="Price per share" v={q ? cents(q.avgPrice) : "—"} />
          <Row k={action === "buy" ? "Shares you get" : "Shares sold"} v={q ? (action === "buy" ? q.out : amt).toFixed(2) : "—"} />
          <Row k="Fee (2 %)" v={q ? money(q.fee) : "—"} />
          <Row k="YES chance after this" v={q ? prob(q.newYesPrice) : "—"} />
          <Row k="Bets close" v={utc(tradingEndsAt)} />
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

/** Plain condition for a side ("funding averages above the normal level (10.95 %/yr)"). */
function condition(side: Side, k: number | null, label: string): string {
  const kTxt = k !== null ? `${+(k * 100).toFixed(2)} %/yr` : label;
  const normal = k !== null && Math.abs(k - NORMAL_APR) < 1e-6;
  const justBelow = k !== null && !normal && k < NORMAL_APR && k >= NORMAL_APR - 0.02;
  if (normal) return side === "YES" ? `funding averages above the normal level (${kTxt})` : `funding stays at the normal level or lower (${kTxt} or less)`;
  if (justBelow) return side === "YES" ? `funding doesn't drop below normal (averages above ${kTxt})` : `funding drops below normal (averages ${kTxt} or less)`;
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
    <span title={utc(ts)} suppressHydrationWarning className="whitespace-nowrap underline decoration-dotted underline-offset-2">
      {day} {hm} your time
    </span>
  );
}

function SideWord({ s }: { s: Side }) {
  return <b className={s === "YES" ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}>{s}</b>;
}

function Stat({ k, v, good, hint }: { k: string; v: string; good?: boolean; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 px-1 py-2 dark:border-zinc-800" title={hint}>
      <dt className="text-[11px] text-zinc-500">{k}</dt>
      <dd className={`mt-0.5 text-sm font-semibold ${good ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{v}</dd>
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
        ? `Bet placed: ${r.expectedOut.toFixed(2)} ${r.side} shares for ${money(r.amountIn)}.`
        : `Cashed out ${r.amountIn.toFixed(2)} ${r.side} shares for ${money(r.expectedOut)}.`;
  return (
    <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
      <div className="font-semibold">
        ✓ {what}
        {r.simulated && <span className="ml-2 rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">simulated</span>}
      </div>
      <div className="mt-1 flex gap-3">
        {r.simulated ? (
          <span className="opacity-70">demo mode: nothing was sent</span>
        ) : (
          <a href={explorerTx(r.signature)} target="_blank" rel="noreferrer" className="underline" data-testid="trade-tx" title={r.signature}>
            Receipt {shortHash(r.signature, 4)} ↗
          </a>
        )}
        <Link href="/portfolio" className="underline">
          See it in My bets →
        </Link>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between">
      <dt>{k}</dt>
      <dd className="text-zinc-700 dark:text-zinc-300">{v}</dd>
    </div>
  );
}

function PositionLine({ pos }: { pos: { YES: number; NO: number } }) {
  const parts = (["YES", "NO"] as const).filter((s) => pos[s] > 0);
  return (
    <div className="num mt-3 border-t border-zinc-200 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400" data-testid="position">
      Your bet here:{" "}
      {parts.map((s, i) => (
        <span key={s}>
          {i > 0 && " · "}
          <b>
            {pos[s].toFixed(2)} {s}
          </b>{" "}
          shares (pay {money(pos[s])} if {s} wins)
        </span>
      ))}
    </div>
  );
}
