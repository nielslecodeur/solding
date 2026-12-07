import type { Metadata } from "next";
import { socialMeta } from "@/lib/share";
import { betMarkets } from "@/lib/leaderboard";
import { PortfolioView } from "@/components/portfolio/PortfolioView";

export const dynamic = "force-dynamic";
const DESCRIPTION =
  "Your Solding hedges and calls: open positions, results and what you can collect. Solana devnet, play money.";
export const metadata: Metadata = {
  title: "My positions",
  description: DESCRIPTION,
  ...socialMeta({ title: "My positions on Solding", description: DESCRIPTION, path: "/portfolio" }),
};

export default async function PortfolioPage() {
  // Market list only (cached 20 s, shared with the home page's chain read); balances are read in the browser.
  const markets = await betMarkets().catch(() => null);
  return <PortfolioView markets={markets ?? []} marketsError={markets === null} />;
}
