// Link-preview card for /leaderboard (static, prerendered). Shared look: app/api/og/card.tsx.
import { OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: Who reads funding best?";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage({
    kicker: "Leaderboard",
    title: ["Who reads", "funding best?"],
    sub: "Ranked by profit across every Solding market: cash-outs, winnings and open positions, minus what went in.",
  });
}
