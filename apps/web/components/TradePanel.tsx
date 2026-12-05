"use client";

import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useState } from "react";
import { cents, prob, shortHash, usd } from "@/lib/format";
import { quote, trade, type Side, type TradeResult } from "@/lib/trade";
import { explorerTx } from "@/lib/constants";
import { useTrader } from "./Providers";

interface Props {
  marketId: string;
  yesPrice: number;
  liquidityUsdc: number;
  strikeLabel: string;
  resolvedOutcome: "YES" | "NO" | "INVALID" | null;
  initialSide?: Side;
  initialAmount?: number;
}

const PRESETS = [10, 50, 100, 250];

export function TradePanel({ marketId, yesPrice: initialYes, liquidityUsdc, strikeLabel, resolvedOutcome, initialSide, initialAmount }: Props) {
  const { address, kind, burner, busy, startBurner, positions, recordTrade } = useTrader();
  const { setVisible } = useWalletModal();
  const [side, setSide] = useState<Side>(initialSide ?? "YES");
  const [amount, setAmount] = useState(initialAmount && initialAmount > 0 ? String(Math.round(initialAmount * 100) / 100) : "50");
  const [yesPrice, setYesPrice] = useState(initialYes);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<TradeResult | null>(null);

  const amt = Number(amount);
  const valid = Number.isFinite(amt) && amt > 0;
  const q = quote(side, valid ? amt : 0, yesPrice, liquidityUsdc);
  const pos = positions[marketId];

  if (resolvedOutcome) {
    return (
      <div className="card p-5">
        <div className="text-sm font-semibold">Trading closed</div>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          This market resolved <b>{resolvedOutcome}</b>.{" "}
          {resolvedOutcome === "INVALID" ? "Both sides are refunded at 0.50." : `${resolvedOutcome} shares redeem for 1 mUSDC each.`}
        </p>
        {pos && <PositionLine pos={pos} />}
      </div>
    );
  }

  const submit = async () => {
    if (!address) return;
    if (!valid) return setError("Enter an amount.");
    if (kind === "burner" && burner && amt > burner.musdc) return setError(`Burner has ${burner.musdc.toFixed(0)} mUSDC.`);
    setError(null);
    setPending(true);
    try {
      const r = await trade({ marketId, side, amountUsdc: amt, yesPrice, liquidityUsdc, trader: address });
      recordTrade(marketId, r);
      setYesPrice(r.newYesPrice);
      setLast(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Trade failed");
    } finally {
      setPending(false);
    }
  };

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
        <div className="text-sm font-semibold">Buy {s}</div>
        <div className={`num text-xs ${on ? "text-white/85" : "text-zinc-500"}`}>{cents(price)}</div>
      </button>
    );
  };

  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between">
        <div className="text-sm font-semibold">Trade</div>
        <div className="text-xs text-zinc-500">pm-AMM · mUSDC</div>
      </div>
      <div className="mt-3 flex gap-2">
        {sideBtn("YES")}
        {sideBtn("NO")}
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        {side === "YES" ? `Pays 1 mUSDC if the TWAP ends above ${strikeLabel}.` : `Pays 1 mUSDC if the TWAP ends at or below ${strikeLabel}.`}
      </p>

      <label className="mt-4 block text-xs font-medium text-zinc-500" htmlFor="amt">
        Amount (mUSDC)
      </label>
      <input
        id="amt"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
        className="num mt-1 w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-lg font-semibold outline-none focus:border-brand-500 dark:border-zinc-700"
      />
      <div className="mt-2 flex gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p}
            onClick={() => setAmount(String(p))}
            className="num flex-1 rounded-md bg-zinc-100 py-1 text-xs font-medium hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
          >
            {p}
          </button>
        ))}
      </div>

      <dl className="num mt-4 space-y-1.5 text-sm">
        <Row k="Avg price" v={valid ? cents(q.avgPrice) : "—"} />
        <Row k="Shares" v={valid ? q.shares.toFixed(2) : "—"} />
        <Row k="Payout if right" v={valid ? usd(q.maxPayout, 2) : "—"} strong />
        <Row k="YES after trade" v={valid ? prob(q.newYesPrice) : "—"} />
      </dl>

      {address ? (
        <button
          onClick={submit}
          disabled={pending || !valid}
          className={`mt-4 w-full rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-60 ${
            side === "YES" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"
          }`}
        >
          {pending ? "Confirming…" : `Buy ${side} for ${valid ? amt : 0} mUSDC`}
        </button>
      ) : (
        <div className="mt-4 space-y-2">
          <button onClick={startBurner} disabled={busy} className="w-full rounded-lg bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
            {busy ? "Creating burner…" : "Try with a burner wallet"}
          </button>
          <button
            onClick={() => setVisible(true)}
            className="w-full rounded-lg border border-zinc-300 py-2.5 text-sm font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Connect wallet (Solflare…)
          </button>
          <p className="text-center text-xs text-zinc-500">Burner: instant devnet wallet with 1,000 mUSDC + 0.02 SOL.</p>
        </div>
      )}
      {kind === "burner" && burner && (
        <p className="num mt-2 text-center text-xs text-zinc-500">
          Burner {shortHash(burner.publicKey, 4)} · {burner.musdc.toFixed(2)} mUSDC{burner.mock ? " (simulated)" : ""}
        </p>
      )}
      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}

      {last && (
        <div className="mt-4 rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-800/60">
          <div className="font-semibold">
            Bought {last.shares.toFixed(2)} {last.side} @ {cents(last.avgPrice)}
            {last.simulated && <span className="ml-2 rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">simulated</span>}
          </div>
          <div className="mt-1 font-mono text-zinc-500">
            {last.simulated ? (
              <>tx {shortHash(last.signature, 8)} (not sent)</>
            ) : (
              <a href={explorerTx(last.signature)} target="_blank" rel="noreferrer" className="underline">
                tx {shortHash(last.signature, 8)}
              </a>
            )}
          </div>
        </div>
      )}
      {pos && <PositionLine pos={pos} />}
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

function PositionLine({ pos }: { pos: { YES: number; NO: number; costUsdc: number } }) {
  return (
    <div className="num mt-3 border-t border-zinc-200 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
      Your position: <b>{pos.YES.toFixed(2)} YES</b> · <b>{pos.NO.toFixed(2)} NO</b> · cost {usd(pos.costUsdc, 2)}
    </div>
  );
}
