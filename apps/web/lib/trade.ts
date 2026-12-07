// Client-side trading on Spark's pm-AMM (Solana DEVNET, mUSDC play money).
// Buy YES/NO, sell back before trading closes, redeem after resolution. Signed by the connected wallet
// (Solflare / any Wallet Standard wallet, via signTransaction) or by the burner keypair. Instructions come from
// @pm-amm/sdk builders; quotes from Spark's exact helper (fee + reserve rescaling included).
//
// RPC budget per trade: 1 getMultipleAccounts (market + the 5 token accounts involved), 1 getLatestBlockhash,
// 1 sendTransaction, then getSignatureStatuses polling. No websockets.
import {
  ComputeBudgetProgram,
  LAMPORTS_PER_SOL,
  PublicKey,
  SendTransactionError,
  Transaction,
  type Connection,
  type Keypair,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PROTOCOL_DAO, type MarketAccount, type SwapDirection } from "@pm-amm/sdk";
import { capitalPhi } from "@pm-amm/sdk/math";
import { KEEPER_AUTHORITY } from "./constants";
import { MIN_SOL, MIN_USDC } from "./onboarding";
import { usd } from "./format";
import { MUSDC_PK, decodeMarket, fromRaw, pmClient, toRaw } from "./pmamm";
import { marketState, minOutput, quoteSwap, type SwapQuote } from "./pm-amm-helpers";

export type Side = "YES" | "NO";

/** Anything that can sign a legacy Transaction: wallet adapter or burner keypair. */
export interface TxSigner {
  publicKey: PublicKey;
  signTransaction(tx: Transaction): Promise<Transaction>;
}

export function keypairSigner(kp: Keypair): TxSigner {
  return {
    publicKey: kp.publicKey,
    async signTransaction(tx) {
      tx.partialSign(kp);
      return tx;
    },
  };
}

export interface TradeResult {
  action: "buy" | "sell" | "redeem";
  side: Side | null;
  /** mUSDC in (buy) or tokens in (sell). */
  amountIn: number;
  /** Expected output from the exact quote (tokens for a buy, mUSDC for a sell). */
  expectedOut: number;
  avgPrice: number;
  feeUsdc: number;
  signature: string;
  simulated: boolean;
}

// ---------- reads ----------

export async function fetchMarket(conn: Connection, market: string): Promise<MarketAccount> {
  const info = await conn.getAccountInfo(new PublicKey(market));
  if (!info) throw new Error("market account not found on devnet");
  return decodeMarket(pmClient(conn), info.data);
}

export interface Portfolio {
  sol: number;
  usdc: number;
  /** token balances by mint (YES / NO mints of any market). */
  tokens: Record<string, number>;
}

/** SOL + every SPL balance of `owner` in 2 RPC calls. */
export async function fetchPortfolio(conn: Connection, owner: PublicKey): Promise<Portfolio> {
  const [lamports, accs] = await Promise.all([
    conn.getBalance(owner),
    conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }),
  ]);
  const tokens: Record<string, number> = {};
  for (const a of accs.value) {
    const info = (a.account.data as { parsed?: { info?: { mint: string; tokenAmount: { uiAmount: number | null } } } }).parsed?.info;
    if (info) tokens[info.mint] = (tokens[info.mint] ?? 0) + Number(info.tokenAmount.uiAmount ?? 0);
  }
  return { sol: lamports / LAMPORTS_PER_SOL, usdc: tokens[MUSDC_PK.toBase58()] ?? 0, tokens };
}

export function marketMints(conn: Connection, market: string): { yes: string; no: string } {
  const c = pmClient(conn);
  const pk = new PublicKey(market);
  return { yes: c.yesMint(pk).toBase58(), no: c.noMint(pk).toBase58() };
}

export function positionIn(p: Portfolio | null, conn: Connection, market: string): { YES: number; NO: number } {
  if (!p) return { YES: 0, NO: 0 };
  const m = marketMints(conn, market);
  return { YES: p.tokens[m.yes] ?? 0, NO: p.tokens[m.no] ?? 0 };
}

// ---------- quotes ----------

export const buyDirection = (s: Side): SwapDirection => (s === "YES" ? "usdcToYes" : "usdcToNo");
export const sellDirection = (s: Side): SwapDirection => (s === "YES" ? "yesToUsdc" : "noToUsdc");

export interface UiQuote {
  out: number; // human units
  fee: number; // mUSDC
  avgPrice: number; // mUSDC per token
  newYesPrice: number;
}

/** Exact pm-AMM quote in human units. Buy: amountIn mUSDC -> tokens. Sell: amountIn tokens -> mUSDC. */
export function exactQuote(m: MarketAccount, action: "buy" | "sell", side: Side, amountIn: number): UiQuote | null {
  if (!(amountIn > 0)) return null;
  const dir = action === "buy" ? buyDirection(side) : sellDirection(side);
  const raw = toRaw(amountIn);
  let q: SwapQuote;
  try {
    q = quoteSwap(m, dir, raw);
  } catch {
    return null;
  }
  if (q.out <= 0) return null;
  const out = fromRaw(q.out);
  // Post-trade price from the curve state the program would leave (u = (y - x) / L, price = Phi(u)).
  const { x, y, lEff: L } = marketState(m);
  let u: number;
  if (action === "buy") {
    const dIn = raw - q.fee; // fee is taken off the input
    u = side === "YES" ? (y + dIn - (x - (q.out - dIn))) / L : (y - (q.out - dIn) - (x + dIn)) / L;
  } else {
    u = side === "YES" ? (y - x - raw) / L : (y - x + raw) / L;
  }
  const avg = action === "buy" ? amountIn / out : out / amountIn;
  return { out, fee: fromRaw(q.fee), avgPrice: avg, newYesPrice: capitalPhi(u) };
}

// ---------- sends ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Extract a readable program error from a failed preflight / send. */
export function readableError(e: unknown): string {
  const logs: string[] =
    (e instanceof SendTransactionError ? e.logs : undefined) ?? ((e as { logs?: string[] })?.logs as string[] | undefined) ?? [];
  const anchor = logs.find((l) => /Error Message:/.test(l));
  if (anchor) return anchor.replace(/^.*Error Message:\s*/, "");
  const msg = e instanceof Error ? e.message : String(e);
  if (/insufficient lamports|insufficient funds for rent|Attempt to debit an account but found no record of a prior credit/i.test(msg))
    return "Not enough devnet SOL to pay fees/rent (insufficient lamports).";
  if (/insufficient funds/i.test(msg)) return "Insufficient mUSDC balance.";
  if (/User rejected/i.test(msg)) return "Signature request rejected.";
  return msg.length > 220 ? msg.slice(0, 220) + "…" : msg;
}

export interface FriendlyTradeError {
  /** One plain-English sentence for the main UI. */
  message: string;
  /** Technical text (program log / RPC error) for a collapsed "Details" block. */
  detail: string;
  /** What the UI can offer: add practice money / fee credits, or nothing. */
  fix?: "money" | "fees";
  /** Transaction signature if one was sent (the bet may still have gone through). */
  signature?: string;
}

/** No play money at all: the first thing to fix (fee credit alone wouldn't let the bet through). */
export const NO_MONEY_MESSAGE = "You don't have any practice money yet. Add some (it's free) to open a position.";
const NO_FEES_MESSAGE = "Your account needs a little fee credit before it can trade. Add it (it's free) and try again.";

/**
 * Pre-flight check before sending a buy / sell, in the order that helps the user: no money first, then no fee
 * credit, then "amount too big". `null` = go ahead. `fix` tells the UI which top-up button to offer.
 */
export function tradeBlocker(
  portfolio: Pick<Portfolio, "sol" | "usdc"> | null,
  action: "buy" | "sell",
  amount: number,
  minSol = MIN_SOL,
  minUsdc = MIN_USDC,
): Pick<FriendlyTradeError, "message" | "fix"> | null {
  if (!portfolio) return null;
  if (action === "buy" && portfolio.usdc < minUsdc) return { message: NO_MONEY_MESSAGE, fix: "money" };
  if (portfolio.sol < minSol) return { message: NO_FEES_MESSAGE, fix: "fees" };
  if (action === "buy" && amount > portfolio.usdc + 1e-9)
    return { message: `You have ${usd(portfolio.usdc, 2)} left. Pick a smaller amount.` };
  return null;
}

/**
 * Plain-English version of a failed bet / cash-out / collect (no raw RPC errors in the main UI).
 * Pass the account's balances when known: with no play money, "add practice money" wins over "fee credit" (a
 * 0-SOL account fails on fees before the program ever looks at its mUSDC).
 */
export function friendlyTradeError(e: unknown, balances?: Pick<Portfolio, "usdc"> | null): FriendlyTradeError {
  const detail = readableError(e);
  const raw = `${detail} ${e instanceof Error ? e.message : String(e)}`;
  const signature = /\(([1-9A-HJ-NP-Za-km-z]{60,90})\)/.exec(raw)?.[1];
  const out = (message: string, fix?: FriendlyTradeError["fix"]): FriendlyTradeError => ({ message, detail, fix, signature });
  if (/User rejected|rejected the request|Signature request rejected/i.test(raw)) return out("You cancelled the request in your wallet. Nothing was sent.");
  // Money before fees: "insufficient funds" alone is the token program (mUSDC); "...for rent" is SOL.
  if (/Insufficient user token balance|Insufficient mUSDC|insufficient funds(?! for rent)/i.test(raw)) return out("You don't have enough practice money for this.", "money");
  const noFees = /devnet SOL|insufficient lamports|funds for rent|no record of a prior credit/i.test(raw);
  if (noFees && balances && balances.usdc < MIN_USDC) return out(NO_MONEY_MESSAGE, "money");
  if (noFees) return out(NO_FEES_MESSAGE, "fees");
  if (/Slippage|below minimum/i.test(raw)) return out("The price moved while your bet was being sent. Check the new numbers and try again.");
  if (/Market has expired|resolved or expired|already resolved|no swaps/i.test(raw)) return out("Betting on this market has closed.");
  if (/Insufficient liquidity/i.test(raw)) return out("That amount is too big for this market right now. Try a smaller amount.");
  if (/not resolved/i.test(raw)) return out("The result isn't in yet. Winnings can be collected once the market has a result.");
  if (/expired before confirmation|confirmation timeout/i.test(raw))
    return out("The network didn't confirm in time. Check “My bets” before trying again: it may have gone through.");
  if (/429|Too many requests|rate.?limit|Failed to fetch|NetworkError|fetch failed|ECONN|timed? ?out/i.test(raw))
    return out("The network is busy right now. Wait a few seconds and try again.");
  if (/transaction failed/i.test(raw)) return out("It didn't go through and your balance is unchanged. Please try again in a moment.");
  return out("Something went wrong. Please try again in a moment.");
}

/** Sign, send, and poll for confirmation (no websocket). Returns the signature. */
export async function sendAndConfirm(conn: Connection, signer: TxSigner, ixs: TransactionInstruction[]): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: signer.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  const signed = await signer.signTransaction(tx);
  const sig = await conn.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 });
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    await sleep(i === 0 ? 800 : 1500);
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new Error(`transaction failed: ${JSON.stringify(st.err)} (${sig})`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    if (i % 8 === 7 && (await conn.getBlockHeight("confirmed")) > lastValidBlockHeight)
      throw new Error(`transaction expired before confirmation (${sig})`);
    if (Date.now() - t0 > 90_000) throw new Error(`confirmation timeout, check the explorer (${sig})`);
  }
}

interface Ctx {
  market: PublicKey;
  m: MarketAccount;
  owner: PublicKey;
  /** Idempotent ATA creations for the accounts that do not exist yet. */
  pre: TransactionInstruction[];
}

/** ONE getMultipleAccounts: market + owner's mUSDC/YES/NO accounts + fee receivers (protocol DAO, creator). */
async function context(conn: Connection, marketAddr: string, owner: PublicKey, withFeeAccounts: boolean): Promise<Ctx> {
  const client = pmClient(conn);
  const market = new PublicKey(marketAddr);
  const want = [MUSDC_PK, client.yesMint(market), client.noMint(market)].map((mint) => ({ mint, owner, ata: getAssociatedTokenAddressSync(mint, owner) }));
  const feeOwners = (creator: PublicKey) => [PROTOCOL_DAO, creator].filter((o) => !o.equals(owner));
  // Creator = keeper for every Solding market; re-checked against the decoded account below.
  if (withFeeAccounts)
    for (const o of feeOwners(new PublicKey(KEEPER_AUTHORITY))) want.push({ mint: MUSDC_PK, owner: o, ata: getAssociatedTokenAddressSync(MUSDC_PK, o, true) });
  const infos = await conn.getMultipleAccountsInfo([market, ...want.map((o) => o.ata)]);
  if (!infos[0]) throw new Error("market account not found on devnet");
  const m = decodeMarket(client, infos[0].data);
  const need = want.filter((_, i) => !infos[i + 1]);
  if (withFeeAccounts && !m.authority.equals(new PublicKey(KEEPER_AUTHORITY)) && !m.authority.equals(owner)) {
    const ata = getAssociatedTokenAddressSync(MUSDC_PK, m.authority, true);
    if (!(await conn.getAccountInfo(ata))) need.push({ mint: MUSDC_PK, owner: m.authority, ata });
  }
  const pre = need.map((n) => createAssociatedTokenAccountIdempotentInstruction(owner, n.ata, n.owner, n.mint));
  return { market, m, owner, pre };
}

async function swap(
  conn: Connection,
  signer: TxSigner,
  marketAddr: string,
  dir: SwapDirection,
  amountHuman: number,
  slippageBps: number,
): Promise<{ sig: string; q: SwapQuote }> {
  const ctx = await context(conn, marketAddr, signer.publicKey, true);
  const amountRaw = toRaw(amountHuman);
  const q = quoteSwap(ctx.m, dir, amountRaw); // throws if resolved/expired
  const ix = await pmClient(conn).ix.swap({
    signer: signer.publicKey,
    market: ctx.market,
    direction: dir,
    amountIn: amountRaw,
    minOutput: minOutput(q, slippageBps),
    creatorAuthority: ctx.m.authority,
    collateralMint: ctx.m.collateralMint,
  });
  // Same budget as the SDK (CU.HEAVY): the curve math uses ~640k CU on a first trade.
  const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
  const sig = await sendAndConfirm(conn, signer, [cu, ...ctx.pre, ix]);
  return { sig, q };
}

export async function buy(conn: Connection, signer: TxSigner, market: string, side: Side, amountUsdc: number, slippageBps = 100): Promise<TradeResult> {
  if (!(amountUsdc > 0)) throw new Error("Amount must be positive");
  const { sig, q } = await swap(conn, signer, market, buyDirection(side), amountUsdc, slippageBps);
  const out = fromRaw(q.out);
  return { action: "buy", side, amountIn: amountUsdc, expectedOut: out, avgPrice: amountUsdc / out, feeUsdc: fromRaw(q.fee), signature: sig, simulated: false };
}

export async function sell(conn: Connection, signer: TxSigner, market: string, side: Side, tokens: number, slippageBps = 100): Promise<TradeResult> {
  if (!(tokens > 0)) throw new Error("Amount must be positive");
  const { sig, q } = await swap(conn, signer, market, sellDirection(side), tokens, slippageBps);
  const out = fromRaw(q.out);
  return { action: "sell", side, amountIn: tokens, expectedOut: out, avgPrice: out / tokens, feeUsdc: fromRaw(q.fee), signature: sig, simulated: false };
}

/** After resolution: claim_winnings pays 1 mUSDC per winning token and burns both sides. */
export async function redeem(conn: Connection, signer: TxSigner, market: string): Promise<TradeResult> {
  const ctx = await context(conn, market, signer.publicKey, false);
  if (!ctx.m.resolved) throw new Error("market is not resolved yet");
  const ix = await pmClient(conn).ix.claimWinnings({ signer: signer.publicKey, market: ctx.market, collateralMint: ctx.m.collateralMint });
  const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
  const sig = await sendAndConfirm(conn, signer, [cu, ...ctx.pre, ix]);
  return { action: "redeem", side: null, amountIn: 0, expectedOut: 0, avgPrice: 0, feeUsdc: 0, signature: sig, simulated: false };
}

// ---------- mock mode (NEXT_PUBLIC_DATA_SOURCE=mock): no transaction is sent ----------

/** Price-impact estimate for a buy, used only when the market is mocked. */
export function mockQuote(side: Side, amountUsdc: number, yesPrice: number, liquidityUsdc: number) {
  const p0 = side === "YES" ? yesPrice : 1 - yesPrice;
  const impact = Math.min(0.97 - p0, (amountUsdc / Math.max(liquidityUsdc, 1)) * 2 * p0 * (1 - p0) * 2);
  const p1 = Math.min(0.99, p0 + Math.max(impact, 0));
  const avgPrice = (p0 + p1) / 2;
  const shares = amountUsdc > 0 ? amountUsdc / avgPrice : 0;
  return { avgPrice, shares, newYesPrice: side === "YES" ? p1 : 1 - p1 };
}

export async function mockBuy(side: Side, amountUsdc: number, yesPrice: number, liquidityUsdc: number): Promise<TradeResult> {
  const q = mockQuote(side, amountUsdc, yesPrice, liquidityUsdc);
  await sleep(700);
  return { action: "buy", side, amountIn: amountUsdc, expectedOut: q.shares, avgPrice: q.avgPrice, feeUsdc: 0, signature: "simulated", simulated: true };
}
