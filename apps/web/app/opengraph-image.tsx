// Link-preview card for the home page, inherited by any route without its own card. Shared look: app/api/og/card.tsx.
import { HOME_CARD, OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: Funding moves. Your PnL shouldn't. Funding insurance for Phoenix perps.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage(HOME_CARD);
}
