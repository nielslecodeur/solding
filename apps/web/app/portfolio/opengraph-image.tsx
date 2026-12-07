// Link-preview card for /portfolio (static, prerendered). Shared look: app/api/og/card.tsx.
import { OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: Your hedges, in one place.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage({
    kicker: "My positions",
    title: ["Your hedges,", "in one place."],
    sub: "Open positions, results and what you can collect, across every Solding market.",
  });
}
