"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTrader } from "./Providers";
import { ErrorNote, OnboardingProgress, WalletLink } from "./onboarding/PracticeStart";
import { explorerAddress } from "@/lib/constants";
import { MIN_SOL, MIN_USDC } from "@/lib/onboarding";

// Wallet modal button renders wallet-dependent markup: client only, avoids hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), {
  ssr: false,
  loading: () => <div className="h-9 w-36 animate-pulse rounded-xl bg-surface-2" />,
});

const NAV = [
  { href: "/", label: "Markets" },
  { href: "/hedge", label: "My funding" },
  { href: "/portfolio", label: "My positions" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/learn", label: "How it works" },
  { href: "/proofs", label: "Proofs" },
];

export function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-lg font-semibold tracking-tight text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400">
          <Logo />
          <span className="text-lg">Solding</span>
          <span
            className="hidden rounded-full border border-mint/25 bg-mint/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-mint sm:inline"
            title="Runs on Solana devnet, nothing real at stake"
          >
            play money
          </span>
        </Link>
        <nav className="order-3 -mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto whitespace-nowrap px-4 text-sm lg:order-none lg:mx-0 lg:w-auto lg:px-0">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" || path.startsWith("/market") : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 rounded-lg px-3 py-1.5 font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brand-400 ${
                  active ? "bg-surface-2 text-white" : "text-zinc-400 hover:text-white"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Account />
        </div>
      </div>
    </header>
  );
}

const usd0 = (x: number) => `$${Math.floor(x).toLocaleString("en-US")}`;

/** Right side: practice balance, or the one-click "Play with $1,000" button, or the connected wallet. */
function Account() {
  const { burner, portfolio, onboarding, startPractice, endBurner, busy, dismissOnboarding } = useTrader();
  const { connected } = useWallet();
  const [startedHere, setStartedHere] = useState(false);

  if (connected)
    return (
      <>
        {portfolio && (
          <span className="num hidden rounded-xl border border-line-strong px-2.5 py-1.5 font-mono text-xs font-medium text-zinc-200 sm:inline" title="Play money (mUSDC on Solana devnet)">
            {usd0(portfolio.usdc)} play money
          </span>
        )}
        <WalletMultiButton />
      </>
    );

  const running = onboarding.phase === "running";
  // Popover with progress / failure, only when onboarding was started from the header (the bet slip shows its own).
  const popover = startedHere && (running || onboarding.phase === "error") && (
    <div className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-line-strong bg-surface p-3 shadow-2xl shadow-black/60">
      {running ? (
        <OnboardingProgress step={onboarding.step} />
      ) : (
        onboarding.error && (
          <ErrorNote error={onboarding.error} step={onboarding.step}>
            <div className="mt-2 flex gap-3 text-xs font-semibold">
              {onboarding.error.retryable && (
                <button onClick={() => startPractice()} className="underline underline-offset-2">
                  Try again
                </button>
              )}
              <button
                onClick={() => {
                  setStartedHere(false);
                  dismissOnboarding();
                }}
                className="opacity-70 hover:opacity-100"
              >
                Close
              </button>
            </div>
          </ErrorNote>
        )
      )}
    </div>
  );

  if (burner && !running) {
    const low = portfolio !== null && (portfolio.usdc < MIN_USDC || portfolio.sol < MIN_SOL);
    return (
      <div className="relative">
        <details className="group">
          <summary
            className="num flex h-9 cursor-pointer list-none items-center gap-2 rounded-xl border border-line-strong px-3 font-mono text-sm font-medium text-zinc-100 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400 [&::-webkit-details-marker]:hidden"
            title="Your practice account (kept in this browser)"
          >
            <span className={`h-2 w-2 rounded-full ${low ? "bg-amber-400" : "bg-mint"}`} />
            <span data-testid="burner-balance">{portfolio ? `${usd0(portfolio.usdc)} practice` : "…"}</span>
          </summary>
          <div className="absolute right-0 top-full z-40 mt-2 w-64 space-y-2.5 rounded-2xl border border-line-strong bg-surface p-4 text-sm shadow-2xl shadow-black/60">
            <div className="text-xs leading-relaxed text-zinc-400">
              Practice account, saved in this browser. Play money only: nothing real at stake.
            </div>
            <Link href="/portfolio" onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")} className="block font-medium text-white hover:underline">
              My positions →
            </Link>
            {low && (
              <button
                onClick={() => {
                  setStartedHere(true);
                  startPractice();
                }}
                disabled={busy}
                className="block font-medium text-brand-400 hover:underline"
              >
                Add $1,000 practice money
              </button>
            )}
            <a href={explorerAddress(burner.publicKey)} target="_blank" rel="noreferrer" className="block font-mono text-xs text-zinc-500 hover:text-zinc-300 hover:underline" data-testid="burner-address" title="Account address on Solana devnet">
              {burner.publicKey.slice(0, 4)}…{burner.publicKey.slice(-4)} ↗
            </a>
            <button onClick={endBurner} className="block text-xs text-zinc-500 hover:text-zinc-200">
              Leave practice account
            </button>
          </div>
        </details>
        {popover}
      </div>
    );
  }

  return (
    <div className="relative flex items-center gap-3">
      <WalletLink className="hidden xl:inline" />
      <button
        onClick={() => {
          setStartedHere(true);
          startPractice();
        }}
        disabled={running}
        className="h-9 rounded-xl bg-brand-500 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:opacity-80"
        data-testid="header-play"
      >
        {running ? (
          <span className="num">Setting up {onboarding.step}/3…</span>
        ) : (
          <>
            <span className="sm:hidden">Play free</span>
            <span className="hidden sm:inline">Play with $1,000</span>
          </>
        )}
      </button>
      {popover}
    </div>
  );
}

export function Logo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-brand-500" />
      <path d="M5 20 C 10 20, 11 9, 16 9 S 22 20, 27 20" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M5 15 H27" stroke="white" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="2 2.5" />
    </svg>
  );
}
