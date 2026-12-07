"use client";

// Header pill shown next to a connected wallet: "keep your wallet on Devnet". Opens by itself the first time a
// wallet connects, and turns amber when the wallet has no devnet SOL, the cheap tell of a wallet on Mainnet
// (or a fresh one), with a button for free play money + fee credits.
import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import { MIN_SOL, MIN_USDC } from "@/lib/onboarding";
import { DEVNET_HOWTO, WALLET_APPS, walletAppFromName } from "@/lib/wallet/mobile";
import { useTrader } from "../Providers";

const SEEN_KEY = "solding.devnetHintSeen";

export function DevnetHint() {
  const { wallet } = useWallet();
  const { portfolio, topUp, busy, fundingLog } = useTrader();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(SEEN_KEY)) setOpen(true);
    } catch {
      /* storage blocked: stay closed */
    }
  }, []);

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
  };

  const noSol = portfolio !== null && portfolio.sol < MIN_SOL;
  const noUsdc = portfolio !== null && portfolio.usdc < MIN_USDC;
  const app = walletAppFromName(wallet?.adapter.name);
  const howto = app ? WALLET_APPS.filter((w) => w.id === app) : WALLET_APPS;

  // No `relative` here: the popover anchors to the header's account area (right edge), so it stays on a 390px screen.
  return (
    <div>
      <button
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        className={`flex h-11 items-center gap-1.5 rounded-xl border px-3 font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-brand-400 sm:h-9 ${
          noSol ? "border-amber-400/40 bg-amber-400/10 text-amber-300" : "border-line-strong text-zinc-300 hover:bg-surface-2"
        }`}
        title="Solding runs on Solana devnet"
        data-testid="devnet-hint"
      >
        <span className={`h-2 w-2 rounded-full ${noSol ? "bg-amber-400" : "bg-mint"}`} />
        Devnet
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Devnet reminder"
          className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-2.5 rounded-2xl border border-line-strong bg-surface p-4 text-sm shadow-2xl shadow-black/60"
        >
          <div className="font-semibold text-white">{noSol ? "No devnet funds in this wallet" : "Keep your wallet on Devnet"}</div>
          <p className="leading-relaxed text-zinc-300">
            {noSol
              ? "If your wallet shows a balance, it's probably on Mainnet. Solding runs on Solana devnet with play money: switch your wallet to Devnet, or bets won't go through."
              : "Solding runs on Solana devnet with play money. Your wallet must be on Devnet too, or bets won't go through."}
          </p>
          <ul className="space-y-1 text-xs leading-relaxed text-zinc-400">
            {howto.map((w) => (
              <li key={w.id}>
                <span className="font-semibold text-zinc-200">{w.name}:</span> {DEVNET_HOWTO[w.id]}
              </li>
            ))}
          </ul>
          {(noSol || noUsdc) && (
            <button
              onClick={() => topUp({ sol: noSol, musdc: noUsdc })}
              disabled={busy}
              className="h-11 w-full rounded-xl bg-brand-500 px-3 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:opacity-60"
            >
              {busy ? "Adding…" : noSol ? "Get free fee credits & play money" : "Get free play money"}
            </button>
          )}
          {fundingLog.length > 0 && (
            <ul className="space-y-0.5 text-xs">
              {fundingLog.map((l) => (
                <li key={l.kind} className={l.ok ? "text-mint" : "text-amber-300"}>
                  {l.text}
                </li>
              ))}
            </ul>
          )}
          <button onClick={close} className="h-11 w-full rounded-xl border border-line-strong text-sm font-semibold text-white hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400">
            Got it
          </button>
        </div>
      )}
    </div>
  );
}
