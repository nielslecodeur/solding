// "Your Phoenix funding": one wallet's Phoenix perps (mainnet, public read-only data) + the open Solding markets
// that can hedge it. Cached 60 s per wallet (lib/phoenix/trader.ts). Never signs or sends anything.
import { data } from "@/lib/data";
import type { HedgeMarket } from "@/components/HedgeCalculator";
import { PhoenixError, phoenixTrader } from "@/lib/phoenix/trader";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Open Phoenix funding markets (devnet pm-AMM). Best effort: never blocks the funding read for more than 6 s. */
async function openMarkets(): Promise<HedgeMarket[]> {
  const list = data
    .listMarkets({ status: "open", venue: "phoenix" })
    .then((ms) =>
      ms.map((m) => ({
        id: m.spec.id,
        venue: m.spec.venue,
        asset: m.spec.asset,
        strikeApr: m.spec.strikeApr,
        windowHours: m.windowHours,
        windowStart: m.spec.windowStart,
        windowEnd: m.spec.windowEnd,
        yesPrice: m.yesPrice,
      })),
    )
    .catch(() => [] as HedgeMarket[]);
  return Promise.race([list, new Promise<HedgeMarket[]>((r) => setTimeout(() => r([]), 6_000))]);
}

export async function GET(_req: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  try {
    const [trader, markets] = await Promise.all([phoenixTrader(decodeURIComponent(wallet)), openMarkets()]);
    return Response.json({ trader, markets }, { headers: { "cache-control": "private, max-age=30" } });
  } catch (e) {
    if (e instanceof PhoenixError) return Response.json({ error: e.message, code: e.code }, { status: e.status });
    console.error("phoenix trader read failed:", e);
    return Response.json({ error: "Couldn't read Phoenix right now. Try again in a minute.", code: "upstream" }, { status: 502 });
  }
}
