// Link-preview card for /stats (static, prerendered: no numbers, so it never goes stale). Shared look: app/api/og/card.tsx.
import { OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: Real usage, counted on-chain.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage({
    kicker: "Live stats",
    title: ["Real usage,", "counted on-chain."],
    sub: "Traders, trades, volume, markets created and settled: every number read from Solana devnet, each one checkable.",
  });
}
