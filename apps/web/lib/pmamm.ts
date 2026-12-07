// pm-AMM access shared by server and browser (no node imports). Thin layer over @pm-amm/sdk: a read-only client
// for instruction builders + account decoding, and Spark's exact quote helpers (lib/pm-amm-helpers.ts).
import { PublicKey, type Connection } from "@solana/web3.js";
import { PmAmmClient, decodeName, type MarketAccount } from "@pm-amm/sdk";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import { MUSDC_MINT, PM_AMM_PROGRAM_ID, SPARK_APP_URL } from "./constants";
import { marketState } from "./pm-amm-helpers";

export const PROGRAM_PK = new PublicKey(PM_AMM_PROGRAM_ID);
export const MUSDC_PK = new PublicKey(MUSDC_MINT);
export const USDC_DECIMALS = 6;
export const toRaw = (human: number) => Math.round(human * 10 ** USDC_DECIMALS);
export const fromRaw = (raw: number | bigint) => Number(raw) / 10 ** USDC_DECIMALS;

const clients = new WeakMap<Connection, PmAmmClient>();
export function pmClient(connection: Connection): PmAmmClient {
  let c = clients.get(connection);
  if (!c) {
    c = PmAmmClient.readOnly(connection, PROGRAM_PK, MUSDC_PK);
    clients.set(connection, c);
  }
  return c;
}

export function decodeMarket(client: PmAmmClient, data: Buffer | Uint8Array): MarketAccount {
  return client.program.coder.accounts.decode("market", Buffer.from(data)) as MarketAccount;
}

/** Plain, serializable snapshot of a pm-AMM market (server -> client props). */
export interface ChainMarket {
  address: string;
  marketId: number;
  name: string;
  authority: string;
  startTs: number;
  endTs: number;
  yesPrice: number;
  resolved: boolean;
  winner: "YES" | "NO" | null;
  /** LP shares outstanding (1 share = 1 mUSDC deposited). */
  lpShares: number;
  appUrl: string;
}

export function toChainMarket(address: PublicKey | string, m: MarketAccount, now = Math.floor(Date.now() / 1000)): ChainMarket {
  const s = marketState(m, now);
  const marketId = m.marketId.toNumber();
  return {
    address: address.toString(),
    marketId,
    name: decodeName(m.name),
    authority: m.authority.toBase58(),
    startTs: m.startTs.toNumber(),
    endTs: m.endTs.toNumber(),
    yesPrice: s.price,
    resolved: m.resolved,
    winner: s.winner === "yes" ? "YES" : s.winner === "no" ? "NO" : null,
    lpShares: i80f48ToNumber(m.totalLpShares) / 10 ** USDC_DECIMALS,
    // Spark's route is app/market/[id] (numeric marketId). Checked 2026-12-07: the server render answers HTTP 500
    // for every id, but the page is client-rendered and loads fine in a browser (market, prices, trade panel).
    appUrl: `${SPARK_APP_URL}/market/${marketId}`,
  };
}
