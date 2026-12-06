import type { Metadata } from "next";
import { betMarkets } from "@/lib/leaderboard";
import { PortfolioView } from "@/components/portfolio/PortfolioView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My bets" };

export default async function PortfolioPage() {
  // Market list only (cached 20 s, shared with the home page's chain read); balances are read in the browser.
  const markets = await betMarkets().catch(() => null);
  return <PortfolioView markets={markets ?? []} marketsError={markets === null} />;
}
