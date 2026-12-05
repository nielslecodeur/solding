"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTrader } from "./Providers";
import { ThemeToggle } from "./ThemeToggle";
import { explorerAddress } from "@/lib/constants";

// Wallet modal button renders wallet-dependent markup: client only, avoids hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), {
  ssr: false,
  loading: () => <div className="h-9 w-36 animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-800" />,
});

const NAV = [
  { href: "/", label: "Markets" },
  { href: "/hedge", label: "Hedge my carry" },
  { href: "/proofs", label: "Proofs" },
];

export function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/85">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <Logo />
          <span className="text-lg">Solding</span>
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            devnet
          </span>
        </Link>
        <nav className="order-3 flex w-full gap-1 text-sm sm:order-none sm:w-auto">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" || path.startsWith("/market") : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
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
          <BurnerControl />
          <WalletMultiButton />
        </div>
      </div>
    </header>
  );
}

function BurnerControl() {
  const { burner, busy, startBurner, endBurner, portfolio } = useTrader();
  const { connected } = useWallet();
  if (connected) return null;
  if (burner)
    return (
      <div
        className="hidden items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs sm:flex dark:border-zinc-700"
        title="Burner wallet (devnet, key stored in this browser)"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <a href={explorerAddress(burner.publicKey)} target="_blank" rel="noreferrer" className="font-mono hover:underline" data-testid="burner-address">
          {burner.publicKey.slice(0, 4)}…{burner.publicKey.slice(-4)}
        </a>
        <span className="num text-zinc-500" data-testid="burner-balance">
          {portfolio ? `${portfolio.usdc.toFixed(0)} mUSDC · ${portfolio.sol.toFixed(3)} SOL` : "…"}
        </span>
        <button onClick={endBurner} className="text-zinc-400 hover:text-rose-500" title="Forget burner wallet">
          ✕
        </button>
      </div>
    );
  return (
    <button
      onClick={startBurner}
      disabled={busy}
      className="hidden h-9 rounded-lg border border-zinc-300 px-3 text-sm font-medium hover:bg-zinc-100 sm:block dark:border-zinc-700 dark:hover:bg-zinc-800"
    >
      {busy ? "Creating…" : "Try with a burner wallet"}
    </button>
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
