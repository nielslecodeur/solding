// Solding's sponsor for practice accounts (and devnet wallets), paid from SPONSOR_SECRET_KEY. DEVNET ONLY.
//   POST {wallet, sol?: boolean = true, musdc?: boolean = false}
//   - sol:   0.01 devnet SOL for fees + token-account rent, once per wallet (Spark's faucet SOL drip is empty).
//   - musdc: fallback play money (SPONSOR_MUSDC_FALLBACK, default 100 mUSDC) for when Spark's faucet refuses
//            (its global daily cap is often hit). Creates the wallet's mUSDC account if needed (sponsor pays rent).
//   Both parts go in ONE transaction. Each part is skipped (with a reason) when it doesn't apply; the reply is 200
//   when anything was sent, else the status of the part that matters most (mUSDC when asked).
// Abuse limits (best effort): SOL only to wallets holding < 0.005 SOL, once per wallet (durable: on-chain memo
// "solding:sponsor:v1" in the wallet's history); mUSDC only to wallets holding < the fallback amount, once per
// wallet per 24 h (memo "solding:sponsor:musdc:v1"); per request: 3 per IP per 24 h and 60 per hour overall (in
// memory, per server instance); refuses when the sponsor is below its SOL reserve or its mUSDC runs out; refuses
// to run on any cluster but devnet (RPC URL check + genesis hash).
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { connection } from "@/lib/server/chain";
import { MUSDC_MINT } from "@/lib/constants";

export const dynamic = "force-dynamic";

const AMOUNT_SOL = Number(process.env.SPONSOR_AMOUNT_SOL || 0.01);
const MAX_WALLET_SOL = 0.005;
const MIN_SPONSOR_SOL = 0.05;
/** Fallback play money in mUSDC (0 turns it off; capped at Spark's own 1,000). */
const FALLBACK_USDC = Math.min(1000, Math.max(0, Number(process.env.SPONSOR_MUSDC_FALLBACK ?? 100) || 0));
const USDC_DECIMALS = 6;
const PER_IP_PER_DAY = Number(process.env.SPONSOR_PER_IP_PER_DAY || 3);
const GLOBAL_PER_HOUR = Number(process.env.SPONSOR_GLOBAL_PER_HOUR || 60);
const MEMO_SOL = "solding:sponsor:v1";
const MEMO_MUSDC = "solding:sponsor:musdc:v1";
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const MINT = new PublicKey(MUSDC_MINT);
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const DAY_MS = 86_400_000;

const byIp = new Map<string, number[]>();
const recent: number[] = [];
const solSponsored = new Set<string>();
const musdcGiven = new Map<string, number>();
const inflight = new Set<string>();
let genesisOk: Promise<boolean> | null = null;

function sponsorKey(): Keypair | null {
  const raw = process.env.SPONSOR_SECRET_KEY;
  if (!raw) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  } catch {
    return null;
  }
}

/** The RPC must be devnet (connection() already refuses a "mainnet" URL; this checks the chain itself). */
function onDevnet(): Promise<boolean> {
  genesisOk ??= connection()
    .getGenesisHash()
    .then((h) => h === DEVNET_GENESIS)
    .catch(() => {
      genesisOk = null; // RPC hiccup: ask again next time
      return false;
    });
  return genesisOk;
}

interface Skip {
  code: string;
  error: string;
}

const err = (status: number, error: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  Response.json({ error, ...extra }, { status, headers });

async function sponsorUsdc(kp: Keypair): Promise<number> {
  const ata = getAssociatedTokenAddressSync(MINT, kp.publicKey);
  try {
    return Number((await connection().getTokenAccountBalance(ata)).value.uiAmount ?? 0);
  } catch {
    return 0; // no token account yet
  }
}

export async function GET() {
  const kp = sponsorKey();
  if (!kp) return Response.json({ enabled: false });
  const [bal, usdc] = await Promise.all([connection().getBalance(kp.publicKey), sponsorUsdc(kp)]);
  return Response.json({
    enabled: true,
    sponsor: kp.publicKey.toBase58(),
    balanceSol: bal / LAMPORTS_PER_SOL,
    amountSol: AMOUNT_SOL,
    balanceMusdc: usdc,
    fallbackMusdc: FALLBACK_USDC,
  });
}

export async function POST(req: Request) {
  const kp = sponsorKey();
  if (!kp) return err(503, "sponsor not configured (SPONSOR_SECRET_KEY)", { code: "off" });

  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return err(403, "cross-origin requests are not allowed");

  let wallet: PublicKey;
  let wantSol = true;
  let wantUsdc = false;
  try {
    const body = (await req.json()) as { wallet?: string; sol?: boolean; musdc?: boolean };
    wallet = new PublicKey(String(body.wallet));
    if (!PublicKey.isOnCurve(wallet.toBytes()) || wallet.equals(kp.publicKey)) throw new Error("bad wallet");
    wantSol = body.sol !== false;
    wantUsdc = body.musdc === true;
  } catch {
    return err(400, "invalid wallet");
  }
  if (!wantSol && !wantUsdc) return err(400, "nothing requested");
  const w = wallet.toBase58();

  const now = Date.now();
  const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();
  const ipHits = (byIp.get(ip) ?? []).filter((t) => now - t < DAY_MS);
  if (ipHits.length >= PER_IP_PER_DAY)
    return err(429, `limit reached for this IP (${PER_IP_PER_DAY} wallets / 24 h)`, { code: "ip_limit", retryAfter: Math.ceil((ipHits[0] + DAY_MS - now) / 1000) });
  while (recent.length && now - recent[0] > 3_600_000) recent.shift();
  if (recent.length >= GLOBAL_PER_HOUR)
    return err(429, "sponsor busy, try again in a few minutes", { code: "busy", retryAfter: Math.ceil((recent[0] + 3_600_000 - now) / 1000) });
  if (inflight.has(w)) return err(409, "a request for this wallet is already running", { code: "inflight" });
  if (!wantUsdc && solSponsored.has(w)) return err(409, "this wallet was already sponsored", { code: "sol_done" });
  if (!(await onDevnet())) return err(503, "refusing to run: the RPC is not Solana devnet", { code: "not_devnet" });

  inflight.add(w);
  try {
    const c = connection();
    const walletUsdcP = wantUsdc
      ? c.getParsedTokenAccountsByOwner(wallet, { mint: MINT }).then((r) =>
          r.value.reduce((a, acc) => a + Number(acc.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0), 0),
        )
      : Promise.resolve(0);
    const [walletInfo, sponsorLamports, history, walletUsdc, sponsorMusdc] = await Promise.all([
      c.getAccountInfo(wallet),
      c.getBalance(kp.publicKey),
      c.getSignaturesForAddress(wallet, { limit: 100 }),
      walletUsdcP,
      wantUsdc ? sponsorUsdc(kp) : Promise.resolve(0),
    ]);
    // Only plain wallets (no account yet, or a system account): never programs, token accounts, PDAs' data accounts.
    if (walletInfo && (walletInfo.executable || !walletInfo.owner.equals(SystemProgram.programId))) return err(400, "not a wallet address", { code: "not_wallet" });
    const walletLamports = walletInfo?.lamports ?? 0;
    const sponsorSol = sponsorLamports / LAMPORTS_PER_SOL;
    if (sponsorSol < MIN_SPONSOR_SOL) return err(503, "sponsor is out of devnet SOL", { code: "sol_empty" });

    // ---- SOL part ----
    let solSkip: Skip | undefined;
    if (wantSol) {
      if (solSponsored.has(w) || history.some((s) => s.memo?.includes(MEMO_SOL))) {
        solSponsored.add(w);
        solSkip = { code: "sol_done", error: "this wallet was already sponsored" };
      } else if (walletLamports / LAMPORTS_PER_SOL >= MAX_WALLET_SOL) solSkip = { code: "sol_held", error: "wallet already has devnet SOL" };
      else if (sponsorSol < MIN_SPONSOR_SOL + AMOUNT_SOL) solSkip = { code: "sol_empty", error: "sponsor is out of devnet SOL" };
    }
    const sendSol = wantSol && !solSkip;

    // ---- mUSDC fallback part ----
    let musdcSkip: Skip | undefined;
    let musdcRetry: number | undefined;
    if (wantUsdc) {
      const lastChain = history.find((s) => s.memo?.includes(MEMO_MUSDC) && !s.err);
      const lastMs = Math.max(musdcGiven.get(w) ?? 0, lastChain ? (lastChain.blockTime ?? now / 1000) * 1000 : 0);
      if (FALLBACK_USDC <= 0) musdcSkip = { code: "musdc_off", error: "fallback play money is turned off" };
      else if (walletUsdc >= FALLBACK_USDC) musdcSkip = { code: "musdc_held", error: `wallet already holds ${walletUsdc} mUSDC` };
      else if (now - lastMs < DAY_MS) {
        musdcRetry = Math.ceil((lastMs + DAY_MS - now) / 1000);
        musdcSkip = { code: "musdc_recent", error: "this wallet already got fallback play money in the last 24 h" };
      } else if (sponsorMusdc < FALLBACK_USDC) musdcSkip = { code: "musdc_empty", error: `sponsor is out of mUSDC (${sponsorMusdc} left)` };
    }
    const sendUsdc = wantUsdc && !musdcSkip;

    if (!sendSol && !sendUsdc) {
      const skip = (wantUsdc ? musdcSkip : solSkip) as Skip;
      const status = /_held$|_done$/.test(skip.code) ? 409 : skip.code === "musdc_recent" ? 429 : 503;
      return err(status, skip.error, { code: skip.code, solSkip, musdcSkip, retryAfter: skip.code === "musdc_recent" ? musdcRetry : undefined });
    }

    const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight });
    if (sendSol) tx.add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: wallet, lamports: Math.round(AMOUNT_SOL * LAMPORTS_PER_SOL) }));
    if (sendUsdc) {
      const src = getAssociatedTokenAddressSync(MINT, kp.publicKey);
      const dst = getAssociatedTokenAddressSync(MINT, wallet);
      // Idempotent: also puts the wallet in the tx's accounts, so the memo shows in its history.
      tx.add(
        createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, dst, wallet, MINT),
        createTransferCheckedInstruction(src, MINT, dst, kp.publicKey, BigInt(Math.round(FALLBACK_USDC * 10 ** USDC_DECIMALS)), USDC_DECIMALS),
      );
    }
    const memo = [sendSol && MEMO_SOL, sendUsdc && MEMO_MUSDC].filter(Boolean).join(" ");
    tx.add(new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(memo, "utf8") }));
    tx.sign(kp);
    const signature = await c.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const st = (await c.getSignatureStatuses([signature])).value[0];
      if (st?.err) return err(502, `transfer failed: ${JSON.stringify(st.err)}`, { code: "tx_failed" });
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") break;
    }
    if (sendSol) solSponsored.add(w);
    if (sendUsdc) musdcGiven.set(w, now);
    byIp.set(ip, [...ipHits, now]);
    recent.push(now);
    return Response.json({ signature, wallet: w, sol: sendSol ? AMOUNT_SOL : 0, musdc: sendUsdc ? FALLBACK_USDC : 0, solSkip, musdcSkip });
  } catch (e) {
    return err(502, e instanceof Error ? e.message.slice(0, 200) : "sponsor error", { code: "error" });
  } finally {
    inflight.delete(w);
  }
}
