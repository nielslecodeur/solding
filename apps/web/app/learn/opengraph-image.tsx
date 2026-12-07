// Link-preview card for /learn (static, prerendered). Shared look: app/api/og/card.tsx.
import { OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: Phoenix funding in 60 seconds.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage({
    kicker: "How it works",
    title: ["Phoenix funding", "in 60 seconds."],
    sub: "Longs pay shorts every hour. See why it hurts, how one YES or NO hedges it, and how every result is proven on-chain.",
  });
}
