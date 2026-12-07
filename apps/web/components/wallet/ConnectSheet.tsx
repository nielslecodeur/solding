"use client";

// "Connect" entry point for every wallet button. Desktop (or a browser with a wallet extension): the usual
// wallet-adapter modal. Phone browser with no wallet inside (iOS Safari, Android Chrome): our own sheet with
//   1. the practice account (recommended, works everywhere),
//   2. Android only: Solana Mobile Wallet Adapter (wallet app installed on the phone),
//   3. "Open in Phantom / Solflare / Backpack" universal links (this page inside the wallet's browser),
// plus a short "switch your wallet to Devnet" note. Inside a wallet's in-app browser, connect to it directly.
import { SolanaMobileWalletAdapterWalletName } from "@solana-mobile/wallet-adapter-mobile";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEVNET_HOWTO, WALLET_APPS, browseLink, canUseMobileWalletAdapter, isMobile } from "@/lib/wallet/mobile";
import { useTrader } from "../Providers";

interface OpenOptions {
  /** What the "practice account" button does (default: startPractice). The header uses it to show its progress popover. */
  onPractice?: () => void;
}

/** Added to "Open in <wallet>" links so the page connects once it is open inside the wallet. */
const CONNECT_PARAM = "connect";
const CONNECT_VALUE = "wallet";

const Ctx = createContext<{ openConnect: (o?: OpenOptions) => void } | null>(null);

export function useConnect() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useConnect outside ConnectProvider");
  return c;
}

export function ConnectProvider({ children }: { children: ReactNode }) {
  const { wallets, wallet, select, connect, connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [sheet, setSheet] = useState<OpenOptions | null>(null);

  const connectTo = useCallback(
    (name: WalletName) => {
      // select() makes WalletProvider connect (autoConnect); if it's already selected, connect explicitly.
      if (wallet?.adapter.name === name) connect().catch(() => {});
      else select(name);
    },
    [wallet, select, connect],
  );

  const openConnect = useCallback(
    (o: OpenOptions = {}) => {
      if (!isMobile(navigator.userAgent, navigator.maxTouchPoints)) return setVisible(true);
      const injected = wallets.filter((w) => w.readyState === WalletReadyState.Installed && w.adapter.name !== SolanaMobileWalletAdapterWalletName);
      if (injected.length === 1) return connectTo(injected[0].adapter.name); // inside Phantom/Solflare/Backpack's browser
      if (injected.length > 1) return setVisible(true);
      setSheet(o);
    },
    [wallets, connectTo, setVisible],
  );

  // Arrived through an "Open in <wallet>" link (?connect=wallet): ask the wallet to connect as soon as it is detected.
  const autoDone = useRef(false);
  useEffect(() => {
    if (autoDone.current) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get(CONNECT_PARAM) !== CONNECT_VALUE) return void (autoDone.current = true);
    const injected = wallets.filter((w) => w.readyState === WalletReadyState.Installed && w.adapter.name !== SolanaMobileWalletAdapterWalletName);
    if (injected.length !== 1 && !connected) return; // wallet not registered yet: wait for the next wallets update
    autoDone.current = true;
    url.searchParams.delete(CONNECT_PARAM);
    window.history.replaceState(window.history.state, "", url);
    if (!connected) connectTo(injected[0].adapter.name);
  }, [wallets, connected, connectTo]);

  const value = useMemo(() => ({ openConnect }), [openConnect]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {sheet && (
        <ConnectSheet
          onClose={() => setSheet(null)}
          onPractice={sheet.onPractice}
          onMobileWallet={
            wallets.some((w) => w.adapter.name === SolanaMobileWalletAdapterWalletName) && canUseMobileWalletAdapter(navigator.userAgent)
              ? () => connectTo(SolanaMobileWalletAdapterWalletName)
              : undefined
          }
        />
      )}
    </Ctx.Provider>
  );
}

function ConnectSheet({ onClose, onPractice, onMobileWallet }: { onClose: () => void; onPractice?: () => void; onMobileWallet?: () => void }) {
  const { burner, startPractice } = useTrader();
  const panel = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState({ href: "", origin: "" });

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set(CONNECT_PARAM, CONNECT_VALUE);
    setPage({ href: url.toString(), origin: window.location.origin });
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const practice = () => {
    onClose();
    if (onPractice) onPractice();
    else if (!burner) startPractice();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose} data-testid="connect-sheet">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-sheet-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-line-strong bg-surface px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl shadow-black/60 outline-none sm:max-w-sm sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="connect-sheet-title" className="text-lg font-semibold text-white">
            How do you want to play?
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl text-zinc-400 transition-colors hover:bg-surface-2 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            ×
          </button>
        </div>

        {/* 1. Practice account: recommended, works on any phone. */}
        <div className="mt-3 rounded-xl border border-brand-500/30 bg-brand-500/10 p-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">Practice account</span>
            <span className="rounded-full bg-mint/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-mint">Recommended</span>
          </div>
          <p className="mt-1 text-sm leading-relaxed text-zinc-300">Free, no sign-up, nothing to install. Play money only: nothing real at stake.</p>
          <button
            onClick={practice}
            className="mt-3 h-12 w-full rounded-xl bg-brand-500 px-4 text-base font-semibold text-white shadow-lg shadow-brand-500/25 transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
            data-testid="sheet-practice"
          >
            {burner ? "Use my practice account" : "Play with free practice money"}
          </button>
        </div>

        {/* 2 + 3. Own wallet. */}
        <div className="mt-5 label-mono">Or use your Solana wallet</div>
        {onMobileWallet && (
          <button
            onClick={() => {
              onClose();
              onMobileWallet();
            }}
            className="mt-2 h-12 w-full rounded-xl bg-white px-4 text-base font-semibold text-black transition-colors hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
            data-testid="sheet-mwa"
          >
            Use a wallet app on this phone
          </button>
        )}
        <p className="mt-3 text-sm text-zinc-300">{onMobileWallet ? "Or open Solding inside your wallet app:" : "Open Solding inside your wallet app:"}</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {WALLET_APPS.map((w) => (
            <a
              key={w.id}
              href={page.href ? browseLink(w.id, page.href, page.origin) : undefined}
              rel="noopener"
              className="flex h-12 items-center justify-center rounded-xl border border-line-strong px-2 text-sm font-semibold text-white transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400"
              data-testid={`open-in-${w.id}`}
            >
              {w.name}
            </a>
          ))}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">Needs the app installed. Solding opens in the wallet’s own browser and asks to connect.</p>

        {/* Devnet reminder. */}
        <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-100">
          <span className="font-semibold text-amber-300">Set your wallet to Devnet.</span> Solding uses Solana devnet (play money), so your wallet must be on
          Devnet too.
          <details className="mt-1.5">
            <summary className="flex min-h-11 cursor-pointer select-none items-center font-medium text-amber-200">How to switch</summary>
            <ul className="space-y-1.5 pb-1 text-xs leading-relaxed">
              {WALLET_APPS.map((w) => (
                <li key={w.id}>
                  <span className="font-semibold">{w.name}:</span> {DEVNET_HOWTO[w.id]}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}
