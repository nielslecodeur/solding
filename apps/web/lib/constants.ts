import type { Asset, Venue } from "./types";

export const VENUES: Venue[] = ["phoenix", "pacifica", "hyperliquid"];
export const ASSETS: Asset[] = ["SOL", "BTC", "ETH"];
export const WINDOWS = [6, 24];

export const VENUE_LABEL: Record<Venue, string> = {
  phoenix: "Phoenix",
  pacifica: "Pacifica",
  hyperliquid: "Hyperliquid",
};

export const RESOLUTION_RULE_URL = "https://github.com/nielslecodeur/solding/blob/main/docs/RESOLUTION.md";

// ---- Solana devnet (DEVNET ONLY: the same program id runs on mainnet with real USDC) ----
export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
/** mUSDC, 6 decimals (devnet play money). */
export const MUSDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
/** Market authority = Solding keeper: the only key that can resolve our markets. */
export const KEEPER_AUTHORITY = process.env.NEXT_PUBLIC_KEEPER_AUTHORITY || "8GTgcv2hiKyxYHevwqTKYcfJq3G7SgxDpyDiABnk4bwe";
export const MARKET_ACCOUNT_SIZE = 443;
export const MEMO_PREFIX = "solding:v1:";
export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";
export const SPARK_FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const SPARK_APP_URL = "https://pm-amm-devnet.vercel.app";

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddress = (addr: string) => `https://explorer.solana.com/address/${addr}?cluster=devnet`;
export const STRIKES = [0.1, 0.1095];
