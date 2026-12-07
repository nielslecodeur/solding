// Link-preview card for /proofs (static, prerendered). Shared look: app/api/og/card.tsx.
import { OG_SIZE, OG_TYPE, pageImage } from "@/app/api/og/card";

export const alt = "Solding: Every result, proven on-chain.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return pageImage({
    kicker: "Proofs of resolution",
    title: ["Every result,", "proven on-chain."],
    sub: "Each settlement ships the exact Phoenix funding samples, their sha256 in a Solana memo, and the TWAP computed from them.",
  });
}
