// Link-preview card for /hedge (static, prerendered). Shared look: app/api/og/card.tsx.
import { OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: What does funding cost your position?";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage({
    kicker: "My funding",
    title: ["What does funding", "cost your position?"],
    sub: "See what funding costs your SOL-PERP position on Phoenix, then lock the next 6 or 24 hours with one YES or NO.",
  });
}
