/**
 * Solding x pm-AMM: thin typed wrapper around `@pm-amm/sdk` for binary funding-rate markets.
 *
 * DEVNET ONLY by default (the same program id also runs on mainnet with real USDC).
 *
 * Module format: CommonJS on purpose (no "type":"module" in package.json). `@anchor-lang/core`
 * is CJS and the SDK's ESM build fails under raw Node ESM on the named `BN` import.
 * Run with `tsx` (scripts) or bundle (Next.js).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ComputeBudgetProgram, Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, decodeName, type MarketAccount, type SwapDirection } from "@pm-amm/sdk";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import type { FundingMarketSpec } from "../../core/types";
import { marketState, minOutput, quoteSwap, type SwapQuote } from "./pm-amm-helpers";

export const DEVNET = {
  rpc: "https://api.devnet.solana.com",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"), // mUSDC, 6 dp
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
  appUrl: "https://pm-amm-devnet.vercel.app",
} as const;

/** Current `Market` account size; older layouts on devnet are skipped by filtering on it. */
export const MARKET_ACCOUNT_SIZE = 443;
/** Offset of `Market.authority` (right after the 8-byte Anchor discriminator). */
const AUTHORITY_OFFSET = 8;
/** On-chain limits (verified in docs + program errors). */
export const LIMITS = { minDurationSecs: 300, nameMaxBytes: 64, minPriceBps: 100, maxPriceBps: 9900 } as const;
const USDC_DECIMALS = 6;

export type Side = "YES" | "NO";
export const toRaw = (human: number) => Math.round(human * 10 ** USDC_DECIMALS);
export const fromRaw = (raw: number | bigint) => Number(raw) / 10 ** USDC_DECIMALS;

export function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

/**
 * Deterministic u48 market id from the Solding spec id, so the market PDA is derivable from the spec
 * alone (no local DB needed) and `createMarket` is idempotent. Same range as the SDK's randomU48.
 */
export function marketIdFor(specId: string): number {
  const h = createHash("sha256").update(`solding:${specId}`).digest();
  return h.readUIntBE(0, 6);
}

/** Market name stored on-chain (1..64 bytes). Uses the question if it fits, else a compact form. */
export function marketNameFor(spec: FundingMarketSpec): string {
  const fits = (s: string) => Buffer.byteLength(s, "utf8") <= LIMITS.nameMaxBytes;
  if (spec.question && fits(spec.question)) return spec.question;
  const pct = +(spec.strikeApr * 100).toFixed(2);
  const hours = Math.round((spec.windowEnd - spec.windowStart) / 3600);
  const end = new Date(spec.windowEnd * 1000).toISOString().slice(5, 16).replace("T", " "); // "12-06 17:00"
  const compact = `${spec.asset} ${spec.venue} funding ${hours}h TWAP>${pct}% APR? ${end}Z`;
  return fits(compact) ? compact : Buffer.from(compact).subarray(0, LIMITS.nameMaxBytes).toString("utf8");
}

export interface MarketView {
  address: string;
  marketId: number;
  name: string;
  authority: string;
  startTs: number;
  endTs: number;
  /** Implied probability of YES (0..1), rescaled to now; 1/0 once resolved. */
  yesPrice: number;
  noPrice: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  winner: Side | null;
  /** Total LP shares (1 share = 1 mUSDC deposited). */
  totalLpShares: number;
  initialPriceBps: number;
  /** App link (reference front routes by numeric id). */
  appUrl: string;
}

export interface CreateMarketResult {
  market: PublicKey;
  marketId: number;
  /** Undefined when the market already existed (idempotent re-run). */
  signature?: string;
  created: boolean;
}

export interface TradeResult {
  signature: string;
  quote: SwapQuote;
  minOut: number;
}

export interface Balances {
  sol: number;
  usdc: number;
  yes?: number;
  no?: number;
}

export class SoldingPmAmm {
  readonly sdk: PmAmmClient;
  readonly connection: Connection;
  readonly wallet?: PublicKey;

  private constructor(sdk: PmAmmClient, connection: Connection, wallet?: PublicKey) {
    this.sdk = sdk;
    this.connection = connection;
    this.wallet = wallet;
  }

  /** Signing client (keeper or trader). */
  static devnet(keypair: Keypair, rpc = process.env.RPC_URL ?? DEVNET.rpc): SoldingPmAmm {
    const connection = new Connection(rpc, "confirmed");
    const provider = new AnchorProvider(connection, new Wallet(keypair), { commitment: "confirmed" });
    return new SoldingPmAmm(PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint), connection, keypair.publicKey);
  }

  /** Read-only client (web/indexer). */
  static devnetReadOnly(rpc = process.env.RPC_URL ?? DEVNET.rpc): SoldingPmAmm {
    const connection = new Connection(rpc, "confirmed");
    return new SoldingPmAmm(PmAmmClient.readOnly(connection, DEVNET.programId, DEVNET.usdcMint), connection);
  }

  marketAddressFor(spec: FundingMarketSpec | string): PublicKey {
    return this.sdk.marketPda(marketIdFor(typeof spec === "string" ? spec : spec.id));
  }

  /**
   * Create the market for `spec` (endTs = spec.windowEnd) and seed it with `initialLiquidityUsdc`
   * (human units) in the same transaction. Idempotent: returns the existing market if already created.
   * The signer becomes the market authority (the only key that can resolve it).
   */
  async createMarket(
    spec: FundingMarketSpec,
    initialLiquidityUsdc: number,
    opts: { initialPriceBps?: number } = {},
  ): Promise<CreateMarketResult> {
    const authority = this.sdk.walletPubkey();
    const marketId = marketIdFor(spec.id);
    const market = this.sdk.marketPda(marketId);
    const existing = await this.sdk.fetchMarket(market);
    if (existing) {
      if (!existing.authority.equals(authority)) throw new Error(`market ${market} exists with another authority`);
      return { market, marketId, created: false };
    }
    const now = Math.floor(Date.now() / 1000);
    if (spec.windowEnd < now + LIMITS.minDurationSecs + 5) {
      throw new Error(`windowEnd must be >= now + ${LIMITS.minDurationSecs}s (on-chain InvalidDuration)`);
    }
    if (!(initialLiquidityUsdc > 0)) throw new Error("initialLiquidityUsdc must be > 0 (a market without liquidity cannot trade)");
    const priceBps = opts.initialPriceBps ?? 5000;
    if (priceBps < LIMITS.minPriceBps || priceBps > LIMITS.maxPriceBps) throw new Error("initialPriceBps must be in 100..9900");

    const ixs = [
      await this.sdk.ix.initializeMarket({
        authority,
        marketId,
        endTs: spec.windowEnd,
        name: marketNameFor(spec),
        initialPriceBps: priceBps,
      }),
      await this.sdk.ix.depositLiquidity({ signer: authority, market, amount: toRaw(initialLiquidityUsdc) }),
    ];
    // Same composition as sdk.send.createMarket (heavy CU budget), but with our own id + absolute endTs.
    const signature = await this.sdk.sendIxs([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ...ixs]);
    return { market, marketId, signature, created: true };
  }

  async fetchRaw(market: PublicKey | string): Promise<MarketAccount> {
    const m = await this.sdk.fetchMarket(new PublicKey(market));
    if (!m) throw new Error(`market ${market.toString()} not found`);
    return m;
  }

  toView(address: PublicKey | string, m: MarketAccount): MarketView {
    const s = marketState(m);
    const marketId = m.marketId.toNumber();
    return {
      address: address.toString(),
      marketId,
      name: decodeName(m.name),
      authority: m.authority.toBase58(),
      startTs: m.startTs.toNumber(),
      endTs: m.endTs.toNumber(),
      yesPrice: s.price,
      noPrice: 1 - s.price,
      secondsLeft: s.secondsLeft,
      expired: s.expired,
      resolved: m.resolved,
      winner: s.winner === "yes" ? "YES" : s.winner === "no" ? "NO" : null,
      totalLpShares: i80f48ToNumber(m.totalLpShares) / 10 ** USDC_DECIMALS,
      initialPriceBps: m.initialPriceBps,
      appUrl: `${DEVNET.appUrl}/market/${marketId}`,
    };
  }

  async getMarket(market: PublicKey | string): Promise<MarketView> {
    return this.toView(market, await this.fetchRaw(market));
  }

  /** Implied probabilities (YES price = P(YES)). */
  async getPrices(market: PublicKey | string): Promise<{ yes: number; no: number }> {
    const v = await this.getMarket(market);
    return { yes: v.yesPrice, no: v.noPrice };
  }

  /** Exact quote (2% fee included). `amountIn` in human units (mUSDC for buys, tokens for sells). */
  async quote(market: PublicKey | string, direction: SwapDirection, amountIn: number): Promise<SwapQuote> {
    return quoteSwap(await this.fetchRaw(market), direction, toRaw(amountIn));
  }

  /** Buy YES or NO tokens with `amountUsdc` mUSDC (human units). Default 1% slippage. */
  async buy(market: PublicKey | string, side: Side, amountUsdc: number, slippageBps = 100): Promise<TradeResult> {
    return this.swap(market, side === "YES" ? "usdcToYes" : "usdcToNo", amountUsdc, slippageBps);
  }

  /** Sell `amountTokens` YES or NO tokens back for mUSDC (human units). Only before endTs. */
  async sell(market: PublicKey | string, side: Side, amountTokens: number, slippageBps = 100): Promise<TradeResult> {
    return this.swap(market, side === "YES" ? "yesToUsdc" : "noToUsdc", amountTokens, slippageBps);
  }

  private async swap(market: PublicKey | string, direction: SwapDirection, amountHuman: number, slippageBps: number): Promise<TradeResult> {
    const pk = new PublicKey(market);
    const m = await this.fetchRaw(pk);
    const amountRaw = toRaw(amountHuman);
    const quote = quoteSwap(m, direction, amountRaw);
    const minOut = minOutput(quote, slippageBps);
    const signature = await this.sdk.send.swap(pk, direction, amountRaw, minOut);
    return { signature, quote, minOut };
  }

  /** Authority-only, after endTs. pm-AMM binary markets have no INVALID outcome. */
  async resolve(market: PublicKey | string, outcome: Side): Promise<string> {
    return this.sdk.send.resolveMarket(new PublicKey(market), outcome === "YES" ? "yes" : "no");
  }

  /**
   * After resolution: claim LP residuals (if the signer is an LP, e.g. the keeper) and then claim
   * winnings (1 mUSDC per winning token; losing tokens are burned). Returns the signatures sent.
   */
  async redeem(market: PublicKey | string): Promise<string[]> {
    const pk = new PublicKey(market);
    const owner = this.sdk.walletPubkey();
    const sigs: string[] = [];
    const lp = await this.sdk.fetchLpPosition(pk, owner);
    if (lp && i80f48ToNumber(lp.shares) > 0) sigs.push(await this.sdk.send.claimLpResiduals(pk));
    const { yes, no } = await this.positions(pk, owner);
    if (yes > 0 || no > 0) sigs.push(await this.sdk.send.claimWinnings(pk));
    return sigs;
  }

  /** Markets created by `authority` (default: this wallet), current layout only, newest first. */
  async listMarkets(authority?: PublicKey | string): Promise<MarketView[]> {
    const auth = new PublicKey(authority ?? this.sdk.walletPubkey());
    // The SDK's typed fetcher only exposes dataSize; the raw Anchor namespace takes memcmp too (one RPC call).
    const ns = this.sdk.program.account as unknown as {
      market: { all(f: object[]): Promise<{ publicKey: PublicKey; account: MarketAccount }[]> };
    };
    const all = await ns.market.all([
      { dataSize: MARKET_ACCOUNT_SIZE },
      { memcmp: { offset: AUTHORITY_OFFSET, bytes: auth.toBase58() } },
    ]);
    return all
      .map((a: { publicKey: PublicKey; account: MarketAccount }) => this.toView(a.publicKey, a.account))
      .sort((a: MarketView, b: MarketView) => b.startTs - a.startTs);
  }

  async positions(market: PublicKey | string, owner: PublicKey): Promise<{ yes: number; no: number }> {
    const pk = new PublicKey(market);
    const atas = [this.sdk.yesMint(pk), this.sdk.noMint(pk)].map((mint) => getAssociatedTokenAddressSync(mint, owner));
    const infos = await this.connection.getMultipleParsedAccounts(atas);
    const amt = (i: number) => {
      const d = infos.value[i]?.data as { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } | undefined;
      return Number(d?.parsed?.info?.tokenAmount?.uiAmount ?? 0);
    };
    return { yes: amt(0), no: amt(1) };
  }

  async balances(owner: PublicKey, market?: PublicKey | string): Promise<Balances> {
    const ata = getAssociatedTokenAddressSync(DEVNET.usdcMint, owner);
    const [lamports, usdc] = await Promise.all([
      this.connection.getBalance(owner),
      this.connection
        .getTokenAccountBalance(ata)
        .then((b) => Number(b.value.uiAmount ?? 0))
        .catch(() => 0),
    ]);
    const out: Balances = { sol: lamports / LAMPORTS_PER_SOL, usdc };
    if (market) Object.assign(out, await this.positions(market, owner));
    return out;
  }
}

export type FaucetResult =
  | { ok: true; signature: string; amount: number; sol: number; solSkipped?: string }
  | { ok: false; status: number; error: string; retryAfterSecs?: number };

/**
 * Devnet faucet: 1,000 mUSDC (+ some devnet SOL during the hackathon), 1 claim / wallet / hour.
 * role "player" = burner-kit funding (1,000 mUSDC + 0.02 SOL).
 */
export async function claimFaucet(wallet: PublicKey, role?: "player"): Promise<FaucetResult> {
  const res = await fetch(DEVNET.faucetUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(role ? { wallet: wallet.toBase58(), role } : { wallet: wallet.toBase58() }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: String(body.error ?? res.statusText),
      retryAfterSecs: Number(res.headers.get("Retry-After")) || undefined,
    };
  }
  return { ok: true, signature: String(body.signature), amount: Number(body.amount), sol: Number(body.sol ?? 0), solSkipped: body.solSkipped ? String(body.solSkipped) : undefined };
}
