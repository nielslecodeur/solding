import type { Asset, Venue } from "./types";

export const VENUES: Venue[] = ["phoenix", "pacifica", "hyperliquid"];
export const ASSETS: Asset[] = ["SOL", "BTC", "ETH"];
export const STRIKES = [0, 0.05, 0.1, 0.2];
export const WINDOWS = [6, 24];

export const VENUE_LABEL: Record<Venue, string> = {
  phoenix: "Phoenix",
  pacifica: "Pacifica",
  hyperliquid: "Hyperliquid",
};

export const RESOLUTION_RULE_URL = "https://github.com/nielslecodeur/solding/blob/main/docs/RESOLUTION.md";
export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddress = (addr: string) => `https://explorer.solana.com/address/${addr}?cluster=devnet`;
