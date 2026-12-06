// Live Phoenix perp market (read-only, public mainnet API), cached ~15 s server-side (lib/phoenix/market.ts).
//   GET /api/phoenix/market/SOL   → PhoenixMarketSnapshot (ticker + last 48 settled hourly prints)
//   GET /api/phoenix/market/all   → { markets: PhoenixTicker[] } for SOL, BTC, ETH (the global ticker strip)
// "SOL-PERP" is accepted as an alias of "SOL".
import { getPhoenixMarket, getPhoenixTickers, isPhoenixAsset } from "@/lib/phoenix/market";

export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "public, max-age=10, s-maxage=15, stale-while-revalidate=30" };

export async function GET(_req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const sym = decodeURIComponent((await params).symbol).toUpperCase().replace(/-PERP$/, "");
  try {
    if (sym === "ALL") {
      const markets = await getPhoenixTickers();
      if (!markets.length) throw new Error("no markets");
      return Response.json({ markets }, { headers: HEADERS });
    }
    if (!isPhoenixAsset(sym)) return Response.json({ error: "unknown market (SOL, BTC, ETH)" }, { status: 404 });
    return Response.json(await getPhoenixMarket(sym), { headers: HEADERS });
  } catch {
    return Response.json({ error: "Phoenix API unavailable" }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
