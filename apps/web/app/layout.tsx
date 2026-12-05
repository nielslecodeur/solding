import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Providers } from "@/components/Providers";
import { RESOLUTION_RULE_URL } from "@/lib/constants";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Solding — Trade the funding rate. Hedge your carry.", template: "%s · Solding" },
  description:
    "Binary prediction markets on Phoenix perp funding rates (Solana), traded on Spark's pm-AMM and resolved automatically from Phoenix's published hourly funding. Solana devnet, play money (mUSDC).",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
};

const themeScript = `try{var t=localStorage.getItem('theme');var d=t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-screen flex-col">
        <Providers>
          <Header />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        </Providers>
        <footer className="border-t border-zinc-200 dark:border-zinc-800">
          <div className="bg-amber-50 px-4 py-2.5 text-center text-sm font-medium text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            Devnet only — play money (mUSDC). Not available as real-money betting.
          </div>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-zinc-500">
            <span>Solding · funding-rate prediction markets on Solana · built on Spark&apos;s pm-AMM</span>
            <span className="flex gap-4">
              <a href={RESOLUTION_RULE_URL} className="hover:text-zinc-900 dark:hover:text-white" target="_blank" rel="noreferrer">
                Resolution rule
              </a>
              <Link href="/proofs" className="hover:text-zinc-900 dark:hover:text-white">
                Proofs
              </Link>
              <a href="https://github.com/nielslecodeur/solding" className="hover:text-zinc-900 dark:hover:text-white" target="_blank" rel="noreferrer">
                GitHub
              </a>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
