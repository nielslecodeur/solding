import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Providers } from "@/components/Providers";
import { TickerStrip } from "@/components/phoenix/TickerStrip";
import { RESOLUTION_RULE_URL } from "@/lib/constants";
import { HOME_DESCRIPTION, SITE_URL, socialMeta } from "@/lib/share";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  // Absolute URLs for og:image / twitter:image / canonical (NEXT_PUBLIC_SITE_URL overrides, e.g. for a preview deploy).
  metadataBase: new URL(SITE_URL),
  applicationName: "Solding",
  title: { default: "Solding — Funding insurance for Phoenix perps", template: "%s · Solding" },
  description:
    "Hedge your Phoenix perp funding. Longs pay shorts every hour: lock the next 6 or 24 hours of SOL-PERP, BTC-PERP or ETH-PERP funding with one YES or NO. Data from Phoenix's public API, markets on Spark's pm-AMM, settled with on-chain proofs. Solana devnet, play money.",
  // Pages replace these wholesale with socialMeta() (lib/share.ts); images come from each segment's opengraph-image.
  ...socialMeta({ title: "Solding — Funding insurance for Phoenix perps", description: HOME_DESCRIPTION }),
};

export const viewport: Viewport = { themeColor: "#050506" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${sans.variable} ${mono.variable}`}>
      <body className="flex min-h-screen flex-col">
        <Providers>
          <Header />
          <TickerStrip />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        </Providers>
        <footer className="mt-16 border-t border-line">
          <div className="relative overflow-hidden border-b border-line bg-surface">
            <div aria-hidden className="dot-grid pointer-events-none absolute inset-0 opacity-[0.12]" />
            <p className="relative mx-auto flex max-w-6xl items-center justify-center gap-2 px-4 py-3 text-center font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-300">
              <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-mint" />
              Play money only. Runs on Solana devnet, nothing real at stake.
            </p>
          </div>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-6 text-xs text-zinc-500">
            <span>Solding · funding-rate prediction markets on Solana · built on Spark&apos;s pm-AMM</span>
            <span className="flex gap-5 font-medium">
              <a href={RESOLUTION_RULE_URL} className="inline-flex min-h-11 items-center transition-colors hover:text-white sm:min-h-0" target="_blank" rel="noreferrer">
                Resolution rule
              </a>
              <Link href="/proofs" className="inline-flex min-h-11 items-center transition-colors hover:text-white sm:min-h-0">
                Proofs
              </Link>
              <Link href="/stats" className="inline-flex min-h-11 items-center transition-colors hover:text-white sm:min-h-0">
                Stats
              </Link>
              <a href="https://github.com/nielslecodeur/solding" className="inline-flex min-h-11 items-center transition-colors hover:text-white sm:min-h-0" target="_blank" rel="noreferrer">
                GitHub
              </a>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
