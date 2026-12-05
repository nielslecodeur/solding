// Client-side trade entry point. Currently SIMULATED: no transaction is sent.
//
// INTEGRATION POINT (packages/pmamm): replace the body of trade() with the real pm-AMM buy:
//   1. build the buy-YES / buy-NO instruction for market.pmAmmAddress with amountUsdc of mUSDC,
//   2. sign with the connected wallet adapter (signTransaction) or the burner Keypair,
//   3. send + confirm on devnet, return the signature and the fill read back from the pool.

export type Side = "YES" | "NO";

export interface TradeRequest {
  marketId: string;
  side: Side;
  amountUsdc: number;
  /** Current pm-AMM YES price (0..1) as displayed. */
  yesPrice: number;
  /** Pool depth used for the price-impact estimate. */
  liquidityUsdc: number;
  /** base58 address of the trader (wallet or burner). */
  trader: string;
}

export interface TradeResult {
  side: Side;
  amountUsdc: number;
  shares: number;
  avgPrice: number;
  newYesPrice: number;
  signature: string;
  simulated: boolean;
}

/** Price-impact estimate for a buy, shared by the quote UI and the simulator. */
export function quote(side: Side, amountUsdc: number, yesPrice: number, liquidityUsdc: number) {
  const p0 = side === "YES" ? yesPrice : 1 - yesPrice;
  // pm-AMM-like: impact grows with size/liquidity and is largest near 50/50.
  const impact = Math.min(0.97 - p0, (amountUsdc / Math.max(liquidityUsdc, 1)) * 2 * p0 * (1 - p0) * 2);
  const p1 = Math.min(0.99, p0 + Math.max(impact, 0));
  const avgPrice = (p0 + p1) / 2;
  const shares = amountUsdc > 0 ? amountUsdc / avgPrice : 0;
  return { avgPrice, shares, newYesPrice: side === "YES" ? p1 : 1 - p1, maxPayout: shares };
}

export async function trade(req: TradeRequest): Promise<TradeResult> {
  if (!(req.amountUsdc > 0)) throw new Error("Amount must be positive");
  const q = quote(req.side, req.amountUsdc, req.yesPrice, req.liquidityUsdc);
  await new Promise((r) => setTimeout(r, 700)); // feels like a confirmation
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const signature = Array.from({ length: 88 }, () => alphabet[Math.floor(Math.random() * 58)]).join("");
  return { side: req.side, amountUsdc: req.amountUsdc, ...q, signature, simulated: true };
}
