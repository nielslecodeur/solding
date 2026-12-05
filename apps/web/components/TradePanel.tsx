"use client";

import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { MarketAccount } from "@pm-amm/sdk";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { cents, prob, shortHash, usd, utc } from "@/lib/format";
import { buy, exactQuote, fetchMarket, mockBuy, mockQuote, positionIn, readableError, redeem, sell, type Side, type TradeResult } from "@/lib/trade";
import { explorerTx } from "@/lib/constants";
import { marketState } from "@/lib/pm-amm-helpers";
import { useTrader } from "./Providers";

interface Props {
  marketId: string;
  /** pm-AMM market account; null = mocked market (trades simulated). */
  pmAmmAddress: string | null;
  yesPrice: number;
  liquidityUsdc: number;
  strikeLabel: string;
  status: "open" | "closed" | "resolved";
  tradingEndsAt: number;
  windowEnd: number;
  resolvedOutcome: "YES" | "NO" | "INVALID" | null;
  initialSide?: Side;
  initialAmount?: number;
}

const PRESETS = [10, 50, 100, 250];
const MIN_SOL = 0.003; // enough for fees + the 2 token accounts of a first trade on a market

export function TradePanel(props: Props) {
  const { marketId, pmAmmAddress, liquidityUsdc, strikeLabel, status, tradingEndsAt, windowEnd, resolvedOutcome, initialSide, initialAmount } = props;
  const { connection, address, signer, portfolio, busy, startBurner, topUp, refresh, fundingLog } = useTrader();
  const { setVisible } = useWalletModal();
  const router = useRouter();
  const [action, setAction] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<Side>(initialSide ?? "YES");
  const [amount, setAmount] = useState(initialAmount && initialAmount > 0 ? String(Math.round(initialAmount * 100) / 100) : "50");
  const [market, setMarket] = useState<MarketAccount | null>(null);
  const [mockYes, setMockYes] = useState(props.yesPrice);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const pos = pmAmmAddress ? positionIn(portfolio, connection, pmAmmAddress) : { YES: 0, NO: 0 };
  const hasPos = pos.YES > 0 || pos.NO > 0;
  const amt = Number(amount);
  const valid = Number.isFinite(amt) && amt > 0;

  const q = isMock
    ? (() => {
        const m = mockQuote(side, valid ? amt : 0, yesPrice, liquidityUsdc);
        return valid ? { out: m.shares, fee: 0, avgPrice: m.avgPrice, newYesPrice: m.newYesPrice } : null;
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
      await Promise.all([loadMarket(), refresh()]);
      if (!r.simulated) router.refresh(); // re-render server stats (price, volume) from chain
    } catch (e) {
      setError(readableError(e));
    } finally {
      setPending(false);
    }
  };

  const submit = () => {
    if (!valid) return setError("Enter an amount.");
    if (isMock) return run(() => mockBuy(side, amt, yesPrice, liquidityUsdc));
    if (!signer || !pmAmmAddress) return;
    if (portfolio && portfolio.sol < MIN_SOL) return setError("This wallet needs a little devnet SOL for fees: click 'Get devnet SOL'.");
    if (action === "buy" && portfolio && amt > portfolio.usdc) return setError(`Balance: ${portfolio.usdc.toFixed(2)} mUSDC.`);
    if (action === "sell" && amt > pos[side] + 1e-9) return setError(`You hold ${pos[side].toFixed(4)} ${side}.`);
    return run(() => (action === "buy" ? buy(connection, signer, pmAmmAddress, side, amt) : sell(connection, signer, pmAmmAddress, side, amt)));
  };

  const doRedeem = () => signer && pmAmmAddress && run(() => redeem(connection, signer, pmAmmAddress));

  // ---------- closed / resolved ----------
  if (status !== "open") {
    return (
      <div className="card p-5">
        <div className="text-sm font-semibold">Trading closed</div>
        {status === "resolved" ? (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            This market resolved <b>{resolvedOutcome}</b>. {resolvedOutcome} tokens redeem for 1 mUSDC each; the other side pays 0.
          </p>
        ) : (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Trading closed when the averaging window opened ({utc(tradingEndsAt)}). The keeper resolves it after {utc(windowEnd)} + 5 min.
          </p>
        )}
        {address && pmAmmAddress && <PositionLine pos={pos} />}
        {status === "resolved" && hasPos && signer && (
          <button
            onClick={doRedeem}
            disabled={pending}
            className="mt-3 w-full rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? "Confirming…" : `Redeem (${(resolvedOutcome === "YES" ? pos.YES : pos.NO).toFixed(2)} mUSDC)`}
          </button>
        )}
        {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
        {last && <TxLine r={last} />}
      </div>
    );
  }

  const sideBtn = (s: Side) => {
    const price = s === "YES" ? yesPrice : 1 - yesPrice;
    const on = side === s;
    const color =
      s === "YES"
        ? on
          ? "border-emerald-500 bg-emerald-500 text-white"
          : "border-zinc-200 hover:border-emerald-400 dark:border-zinc-700"
        : on
          ? "border-rose-500 bg-rose-500 text-white"
          : "border-zinc-200 hover:border-rose-400 dark:border-zinc-700";
    return (
      <button onClick={() => setSide(s)} className={`flex-1 rounded-lg border px-3 py-2.5 text-left transition-colors ${color}`}>
        <div className="text-sm font-semibold">
          {action === "buy" ? "Buy" : "Sell"} {s}
        </div>
        <div className={`num text-xs ${on ? "text-white/85" : "text-zinc-500"}`}>{cents(price)}</div>
      </button>
    );
  };

  const lowSol = portfolio !== null && portfolio.sol < MIN_SOL;
  const lowUsdc = portfolio !== null && portfolio.usdc < 1;

  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between">
        <div className="flex gap-1 text-sm">
          {(["buy", "sell"] as const).map((a) => (
            <button
              key={a}
              onClick={() => setAction(a)}
              disabled={isMock && a === "sell"}
              className={`rounded-md px-2.5 py-1 font-semibold capitalize disabled:opacity-40 ${
                action === a ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              }`}
            >
              {a}
            </button>
          ))}
        </div>
        <div className="text-xs text-zinc-500">pm-AMM · mUSDC · devnet</div>
      </div>
      <div className="mt-3 flex gap-2">
        {sideBtn("YES")}
        {sideBtn("NO")}
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        {side === "YES" ? `Pays 1 mUSDC if the TWAP ends strictly above ${strikeLabel}.` : `Pays 1 mUSDC if the TWAP ends at or below ${strikeLabel} (or data is insufficient).`}{" "}
        Trading closes {utc(tradingEndsAt)}.
      </p>

      <label className="mt-4 block text-xs font-medium text-zinc-500" htmlFor="amt">
        {action === "buy" ? "Amount (mUSDC)" : `Tokens to sell (you hold ${pos[side].toFixed(2)} ${side})`}
      </label>
      <input
        id="amt"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
        className="num mt-1 w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-lg font-semibold outline-none focus:border-brand-500 dark:border-zinc-700"
      />
      <div className="mt-2 flex gap-1.5">
        {action === "buy"
          ? PRESETS.map((p) => (
              <button
                key={p}
                onClick={() => setAmount(String(p))}
                className="num flex-1 rounded-md bg-zinc-100 py-1 text-xs font-medium hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
              >
                {p}
              </button>
            ))
          : [0.25, 0.5, 1].map((f) => (
              <button
                key={f}
                onClick={() => setAmount(String(Math.floor(pos[side] * f * 1e6) / 1e6))}
                className="num flex-1 rounded-md bg-zinc-100 py-1 text-xs font-medium hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
              >
                {f === 1 ? "Max" : `${f * 100}%`}
              </button>
            ))}
      </div>

      <dl className="num mt-4 space-y-1.5 text-sm">
        <Row k="Avg price" v={q ? cents(q.avgPrice) : "—"} />
        {action === "buy" ? (
          <>
            <Row k="Tokens" v={q ? q.out.toFixed(2) : "—"} />
            <Row k="Payout if right" v={q ? usd(q.out, 2) : "—"} strong />
          </>
        ) : (
          <Row k="You receive" v={q ? `${q.out.toFixed(2)} mUSDC` : "—"} strong />
        )}
        <Row k="Fee (2 %)" v={q ? `${q.fee.toFixed(2)} mUSDC` : "—"} />
        <Row k="YES after trade" v={q ? prob(q.newYesPrice) : "—"} />
      </dl>

      {address ? (
        <button
          onClick={submit}
          disabled={pending || !valid || (!isMock && !market)}
          className={`mt-4 w-full rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-60 ${
            side === "YES" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"
          }`}
        >
          {pending ? "Confirming on devnet…" : action === "buy" ? `Buy ${side} for ${valid ? amt : 0} mUSDC` : `Sell ${valid ? amt : 0} ${side}`}
        </button>
      ) : (
        <div className="mt-4 space-y-2">
          <button onClick={startBurner} disabled={busy} className="w-full rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
            {busy ? "Creating + funding burner…" : "Try with a burner wallet"}
          </button>
          <button
            onClick={() => setVisible(true)}
            className="w-full rounded-lg border border-zinc-300 py-2.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Connect wallet (Solflare…, set to devnet)
          </button>
          <p className="text-center text-xs text-zinc-500">Burner: instant devnet wallet, funded with 1,000 mUSDC (Spark faucet) + 0.01 SOL.</p>
        </div>
      )}

      {address && !isMock && (
        <div className="num mt-2 space-y-1 text-center text-xs text-zinc-500">
          <div>
            {shortHash(address, 4)} · {portfolio ? `${portfolio.usdc.toFixed(2)} mUSDC · ${portfolio.sol.toFixed(4)} SOL` : "loading balances…"}
          </div>
          {(lowSol || lowUsdc) && (
            <div className="flex justify-center gap-2">
              {lowUsdc && (
                <button onClick={() => topUp({ musdc: true, sol: false })} disabled={busy} className="rounded-md border border-zinc-300 px-2 py-0.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                  Get 1,000 mUSDC
                </button>
              )}
              {lowSol && (
                <button onClick={() => topUp({ sol: true, musdc: false })} disabled={busy} className="rounded-md border border-zinc-300 px-2 py-0.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                  Get devnet SOL
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {fundingLog.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs">
          {fundingLog.map((f) => (
            <li key={f.kind} className={f.ok ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
              {f.text}{" "}
              {f.signature && (
                <a href={explorerTx(f.signature)} target="_blank" rel="noreferrer" className="font-mono underline">
                  tx
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
      {last && <TxLine r={last} />}
      {address && pmAmmAddress && hasPos && <PositionLine pos={pos} />}
    </div>
  );
}

function TxLine({ r }: { r: TradeResult }) {
  const what =
    r.action === "redeem"
      ? "Redeemed"
      : r.action === "buy"
        ? `Bought ~${r.expectedOut.toFixed(2)} ${r.side} for ${r.amountIn} mUSDC`
        : `Sold ${r.amountIn} ${r.side} for ~${r.expectedOut.toFixed(2)} mUSDC`;
  return (
    <div className="mt-4 rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-800/60">
      <div className="font-semibold">
        {what}
        {r.simulated && <span className="ml-2 rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">simulated</span>}
      </div>
      <div className="mt-1 font-mono text-zinc-500">
        {r.simulated ? (
          <>no transaction sent (mock mode)</>
        ) : (
          <a href={explorerTx(r.signature)} target="_blank" rel="noreferrer" className="underline" data-testid="trade-tx">
            tx {shortHash(r.signature, 8)} ↗
          </a>
        )}
      </div>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between">
      <dt className="text-zinc-500">{k}</dt>
      <dd className={strong ? "font-semibold" : ""}>{v}</dd>
    </div>
  );
}

function PositionLine({ pos }: { pos: { YES: number; NO: number } }) {
  return (
    <div className="num mt-3 border-t border-zinc-200 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400" data-testid="position">
      Your position (on-chain): <b>{pos.YES.toFixed(2)} YES</b> · <b>{pos.NO.toFixed(2)} NO</b>
    </div>
  );
}
