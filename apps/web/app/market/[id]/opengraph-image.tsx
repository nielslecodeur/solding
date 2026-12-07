// Link-preview card for one market (X, Discord, Telegram, WhatsApp): ticker tag, question, YES/NO prices or the
// result, live Phoenix funding vs the strike. Unknown id or slow chain: falls back, never errors (app/api/og/card.tsx).
import { marketImage, OG_SIZE, OG_TYPE } from "@/app/api/og/card";
import { decodeId, loadMarketPreview } from "@/app/api/og/preview";

export const alt = "Solding market: the question, live YES/NO prices and Phoenix funding vs the strike";
export const size = OG_SIZE;
export const contentType = OG_TYPE;
// Live odds: render per request; the CDN caches it via the response's Cache-Control (5 min live, 1 day settled).
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadMarketPreview(decodeId((await params).id), { funding: true }).catch(() => null);
  return marketImage(p);
}
