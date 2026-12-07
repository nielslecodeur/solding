"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTrader } from "./Providers";
import { ErrorNote, OnboardingNotice, OnboardingProgress, WalletLink } from "./onboarding/PracticeStart";
import { useConnect } from "./wallet/ConnectSheet";
import { DevnetHint } from "./wallet/DevnetHint";
import { explorerAddress } from "@/lib/constants";
import { MIN_SOL, MIN_USDC } from "@/lib/onboarding";

// Wallet modal button renders wallet-dependent markup: client only, avoids hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), {
  ssr: false,
  loading: () => <div className="h-11 w-36 animate-pulse rounded-xl bg-surface-2 sm:h-9" />,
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
        <Nav path={path} />
        <div className="relative ml-auto flex items-center gap-2">
          <Account />
        </div>
      </div>
    </header>
  );
}

/** Tabs. Under lg they scroll sideways: the active tab is scrolled into view and the cut edge fades out. */
function Nav({ path }: { path: string }) {
  const ref = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    const sync = () =>
      setEdges({ left: nav.scrollLeft > 4, right: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4 });
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
    sync();
    nav.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      nav.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [path]);
  const fade = (on: boolean) => (on ? "transparent, black 40px" : "black, black");
  const mask = edges.left || edges.right ? `linear-gradient(to right, ${fade(edges.left)}, black calc(100% - 40px), ${edges.right ? "transparent" : "black"})` : undefined;
  return (
    <nav
      ref={ref}
      aria-label="Main"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
      className="relative order-3 -mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto whitespace-nowrap px-4 text-sm [scrollbar-width:none] lg:order-none lg:mx-0 lg:w-auto lg:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" || path.startsWith("/market") : path.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 shrink-0 items-center rounded-lg px-3 font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brand-400 lg:min-h-0 lg:py-1.5 ${
              active ? "bg-surface-2 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

const usd0 = (x: number) => `$${Math.floor(x).toLocaleString("en-US")}`;

/** Right side: practice balance, or the one-click "Play for free" button, or the connected wallet. */
function Account() {
  const { burner, portfolio, onboarding, startPractice, endBurner, busy, dismissOnboarding } = useTrader();
  const { connected } = useWallet();
  const { openConnect } = useConnect();
  const [startedHere, setStartedHere] = useState(false);
  const practiceHere = () => {
    setStartedHere(true);
    startPractice();
  };

  if (connected)
    return (
      <>
        {portfolio && (
          <span className="num hidden rounded-xl border border-line-strong px-2.5 py-1.5 font-mono text-xs font-medium text-zinc-200 sm:inline" title="Play money (mUSDC on Solana devnet)">
            {usd0(portfolio.usdc)} play money
          </span>
        )}
        <DevnetHint />
        <WalletMultiButton />
      </>
    );

  const running = onboarding.phase === "running";
  const closePopover = () => {
    setStartedHere(false);
    dismissOnboarding();
  };
  // Popover with progress / failure / a note on where the money came from, only when onboarding was started from
  // the header (the bet slip shows its own).
  const notice = onboarding.phase === "done" ? onboarding.notice : null;
  const popover = startedHere && (running || onboarding.phase === "error" || notice) && (
    <div className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-line-strong bg-surface p-3 shadow-2xl shadow-black/60">
      {running ? (
        <OnboardingProgress step={onboarding.step} />
      ) : notice ? (
        <OnboardingNotice text={notice}>
          <button onClick={closePopover} className="mt-2 text-xs font-semibold opacity-80 hover:opacity-100">
            Got it
          </button>
        </OnboardingNotice>
      ) : (
        onboarding.error && (
          <ErrorNote error={onboarding.error} step={onboarding.step}>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-semibold">
              {onboarding.error.retryable && (
                <button onClick={() => startPractice()} className="underline underline-offset-2">
                  Try again
                </button>
              )}
              {!onboarding.error.retryable && <WalletLink className="!min-h-0 !text-xs font-semibold text-amber-100 underline" />}
              <button onClick={closePopover} className="opacity-70 hover:opacity-100">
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
            className="num flex h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-line-strong px-3 font-mono text-sm font-medium text-zinc-100 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400 sm:h-9 [&::-webkit-details-marker]:hidden"
            title="Your practice account (kept in this browser)"
          >
            <span className={`h-2 w-2 rounded-full ${low ? "bg-amber-400" : "bg-mint"}`} />
            <span data-testid="burner-balance">{portfolio ? `${usd0(portfolio.usdc)} practice` : "…"}</span>
          </summary>
          <div className="absolute right-0 top-full z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] space-y-1 rounded-2xl border border-line-strong bg-surface p-4 text-sm shadow-2xl shadow-black/60">
            <div className="text-xs leading-relaxed text-zinc-400">
              Practice account, saved in this browser. Play money only: nothing real at stake.
            </div>
            <Link href="/portfolio" onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")} className="flex min-h-11 items-center font-medium text-white hover:underline sm:min-h-8">
              My positions →
            </Link>
            {low && (
              <button
                onClick={practiceHere}
                disabled={busy}
                className="flex min-h-11 items-center font-medium text-brand-400 hover:underline sm:min-h-8"
              >
                {portfolio && portfolio.usdc < MIN_USDC ? "Add practice money" : "Finish setup (fee credit)"}
              </button>
            )}
            <a href={explorerAddress(burner.publicKey)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center font-mono text-xs text-zinc-500 hover:text-zinc-300 hover:underline sm:min-h-8" data-testid="burner-address" title="Account address on Solana devnet">
              {burner.publicKey.slice(0, 4)}…{burner.publicKey.slice(-4)} ↗
            </a>
            <button onClick={endBurner} className="flex min-h-11 items-center text-xs text-zinc-500 hover:text-zinc-200 sm:min-h-8">
              Leave practice account
            </button>
          </div>
        </details>
        {popover}
      </div>
    );
  }

  return (
    <div className="relative flex items-center gap-2 xl:gap-3">
      <WalletLink className="hidden xl:inline" />
      {/* Phones / tablets: a real button (the text link above only fits on wide screens). */}
      <button
        onClick={() => openConnect({ onPractice: practiceHere })}
        disabled={running}
        className="h-11 rounded-xl border border-line-strong px-3 text-sm font-semibold text-zinc-100 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-400 disabled:opacity-60 sm:h-9 lg:hidden"
        title="Connect Phantom, Solflare, Backpack or any Solana wallet set to devnet"
        data-testid="header-wallet"
      >
        Wallet
      </button>
      <button
        onClick={practiceHere}
        disabled={running}
        className="h-11 rounded-xl sm:h-9 bg-brand-500 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:opacity-80"
        data-testid="header-play"
      >
        {running ? (
          <span className="num">Setting up {onboarding.step}/3…</span>
        ) : (
          <>
            <span className="sm:hidden">Play free</span>
            <span className="hidden sm:inline">Play for free</span>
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
