// Devnet SOL sponsor for new burner wallets: sends 0.01 SOL once per wallet from SPONSOR_SECRET_KEY.
// Spark's faucet gives mUSDC but its SOL drip is empty, and a wallet needs SOL for fees + token-account rent.
// Abuse limits (best effort): only to wallets holding < 0.005 SOL; once per wallet (durable: an on-chain memo
// "solding:sponsor:v1" in the wallet's history); 3 per IP per 24 h and 60 per hour overall (in memory, per
// server instance); refuses when the sponsor is below its reserve. DEVNET ONLY.
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { connection } from "@/lib/server/chain";

export const dynamic = "force-dynamic";

const AMOUNT_SOL = Number(process.env.SPONSOR_AMOUNT_SOL || 0.01);
const MAX_WALLET_SOL = 0.005;
const MIN_SPONSOR_SOL = 0.05;
const PER_IP_PER_DAY = Number(process.env.SPONSOR_PER_IP_PER_DAY || 3);
const GLOBAL_PER_HOUR = Number(process.env.SPONSOR_GLOBAL_PER_HOUR || 60);
const MEMO = "solding:sponsor:v1";
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

const byIp = new Map<string, number[]>();
const recent: number[] = [];
const sponsored = new Set<string>();
const inflight = new Set<string>();

function sponsorKey(): Keypair | null {
  const raw = process.env.SPONSOR_SECRET_KEY;
  if (!raw) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  } catch {
    return null;
  }
}

const err = (status: number, error: string) => Response.json({ error }, { status });

export async function GET() {
  const kp = sponsorKey();
  if (!kp) return Response.json({ enabled: false });
  const bal = (await connection().getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  return Response.json({ enabled: true, sponsor: kp.publicKey.toBase58(), balanceSol: bal, amountSol: AMOUNT_SOL });
}

export async function POST(req: Request) {
  const kp = sponsorKey();
  if (!kp) return err(503, "sponsor not configured (SPONSOR_SECRET_KEY)");

  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return err(403, "cross-origin requests are not allowed");

  let wallet: PublicKey;
  try {
    const body = (await req.json()) as { wallet?: string };
    wallet = new PublicKey(String(body.wallet));
    if (!PublicKey.isOnCurve(wallet.toBytes())) throw new Error("off-curve");
  } catch {
    return err(400, "invalid wallet");
  }
  const w = wallet.toBase58();

  const now = Date.now();
  const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();
  const ipHits = (byIp.get(ip) ?? []).filter((t) => now - t < 86_400_000);
  if (ipHits.length >= PER_IP_PER_DAY) return err(429, `limit reached for this IP (${PER_IP_PER_DAY} wallets / 24 h)`);
  while (recent.length && now - recent[0] > 3_600_000) recent.shift();
  if (recent.length >= GLOBAL_PER_HOUR) return err(429, "sponsor busy, try again in a few minutes");
  if (sponsored.has(w) || inflight.has(w)) return err(409, "this wallet was already sponsored");

  inflight.add(w);
  try {
    const c = connection();
    const [walletLamports, sponsorLamports, history] = await Promise.all([
      c.getBalance(wallet),
      c.getBalance(kp.publicKey),
      c.getSignaturesForAddress(wallet, { limit: 100 }),
    ]);
    if (walletLamports / LAMPORTS_PER_SOL >= MAX_WALLET_SOL) return err(409, "wallet already has devnet SOL");
    if (history.some((s) => s.memo?.includes(MEMO))) {
      sponsored.add(w);
      return err(409, "this wallet was already sponsored");
    }
    if (sponsorLamports / LAMPORTS_PER_SOL < MIN_SPONSOR_SOL + AMOUNT_SOL) return err(503, "sponsor is out of devnet SOL");

    const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight }).add(
      SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: wallet, lamports: Math.round(AMOUNT_SOL * LAMPORTS_PER_SOL) }),
      new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(MEMO, "utf8") }),
    );
    tx.sign(kp);
    const signature = await c.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const st = (await c.getSignatureStatuses([signature])).value[0];
      if (st?.err) return err(502, `transfer failed: ${JSON.stringify(st.err)}`);
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") break;
    }
    sponsored.add(w);
    byIp.set(ip, [...ipHits, now]);
    recent.push(now);
    return Response.json({ signature, sol: AMOUNT_SOL, wallet: w });
  } catch (e) {
    return err(502, e instanceof Error ? e.message.slice(0, 200) : "sponsor error");
  } finally {
    inflight.delete(w);
  }
}
