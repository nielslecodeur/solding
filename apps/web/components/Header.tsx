"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTrader } from "./Providers";
import { ThemeToggle } from "./ThemeToggle";
import { ErrorNote, OnboardingProgress, WalletLink } from "./onboarding/PracticeStart";
import { explorerAddress } from "@/lib/constants";
import { MIN_SOL, MIN_USDC } from "@/lib/onboarding";

// Wallet modal button renders wallet-dependent markup: client only, avoids hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), {
  ssr: false,
  loading: () => <div className="h-9 w-36 animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-800" />,
});

const NAV = [
  { href: "/", label: "Markets" },
  { href: "/portfolio", label: "My bets" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/learn", label: "How it works" },
  { href: "/hedge", label: "Hedge my carry" },
  { href: "/proofs", label: "Proofs" },
];

export function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/85">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
          <Logo />
          <span className="text-lg">Solding</span>
          <span
            className="hidden rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 sm:inline dark:bg-amber-500/15 dark:text-amber-300"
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
                className={`shrink-0 rounded-md px-3 py-1.5 font-medium transition-colors ${
                  active
                    ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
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
          <span className="num hidden rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium sm:inline dark:border-zinc-700" title="Play money (mUSDC on Solana devnet)">
            {usd0(portfolio.usdc)} play money
          </span>
        )}
        <WalletMultiButton />
      </>
    );

  const running = onboarding.phase === "running";
  // Popover with progress / failure, only when onboarding was started from the header (the bet slip shows its own).
  const popover = startedHere && (running || onboarding.phase === "error") && (
    <div className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
      {running ? (
        <OnboardingProgress step={onboarding.step} />
      ) : (
        onboarding.error && (
          <ErrorNote error={onboarding.error} step={onboarding.step}>
            <div className="mt-2 flex gap-3 text-xs font-semibold">
              {onboarding.error.retryable && (
                <button onClick={() => startPractice()} className="underline">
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
            className="num flex cursor-pointer list-none items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800 [&::-webkit-details-marker]:hidden"
            title="Your practice account (kept in this browser)"
          >
            <span className={`h-2 w-2 rounded-full ${low ? "bg-amber-500" : "bg-emerald-500"}`} />
            <span data-testid="burner-balance">{portfolio ? `${usd0(portfolio.usdc)} practice` : "…"}</span>
          </summary>
          <div className="absolute right-0 top-full z-40 mt-2 w-64 space-y-2 rounded-xl border border-zinc-200 bg-white p-3 text-sm shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
            <div className="text-xs text-zinc-500">
              Practice account, saved in this browser. Play money only: nothing real at stake.
            </div>
            <Link href="/portfolio" onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")} className="block font-medium hover:underline">
              My bets →
            </Link>
            {low && (
              <button
                onClick={() => {
                  setStartedHere(true);
                  startPractice();
                }}
                disabled={busy}
                className="block font-medium text-brand-600 hover:underline"
              >
                Add $1,000 practice money
              </button>
            )}
            <a href={explorerAddress(burner.publicKey)} target="_blank" rel="noreferrer" className="block font-mono text-xs text-zinc-500 hover:underline" data-testid="burner-address" title="Account address on Solana devnet">
              {burner.publicKey.slice(0, 4)}…{burner.publicKey.slice(-4)} ↗
            </a>
            <button onClick={endBurner} className="block text-xs text-zinc-500 hover:text-rose-500">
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
        className="h-9 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-80"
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
      <rect width="32" height="32" rx="8" className="fill-brand-600" />
      <path d="M5 20 C 10 20, 11 9, 16 9 S 22 20, 27 20" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M5 15 H27" stroke="white" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="2 2.5" />
    </svg>
  );
}
