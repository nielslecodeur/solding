/**
 * G1 gate: end-to-end pm-AMM on DEVNET.
 *   fund keeper + 2 traders -> create a short funding market -> buy YES / buy NO / sell -> wait endTs
 *   -> resolve -> redeem -> balances. Every tx signature is printed and saved to runs/e2e-<ts>.json.
 *
 *   npm run e2e            (from packages/pmamm)
 *   env: SOLDING_KEY_DIR (default ~/.config/solding), RPC_URL, E2E_OUTCOME=YES|NO, E2E_DURATION=360
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { mapAnchorError } from "@pm-amm/sdk";
import type { FundingMarketSpec } from "../../core/types";
import { DEVNET, SoldingPmAmm, claimFaucet, loadKeypair, type Side } from "../src/client";

const KEY_DIR = process.env.SOLDING_KEY_DIR ?? join(homedir(), ".config", "solding");
const OUTCOME = (process.env.E2E_OUTCOME ?? "YES") as Side;
const DURATION = Number(process.env.E2E_DURATION ?? 360); // on-chain minimum is 300 s
const LIQUIDITY = 100; // mUSDC seeded by the keeper
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const log: { step: string; signature?: string; detail?: unknown }[] = [];
function record(step: string, signature?: string, detail?: unknown) {
  log.push({ step, signature, detail });
  console.log(`  [${step}]${signature ? ` tx ${signature}` : ""}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ""}`);
}

function loadOrCreate(name: string): Keypair {
  mkdirSync(KEY_DIR, { recursive: true });
  const path = join(KEY_DIR, `devnet-${name}.json`);
  if (existsSync(path)) return loadKeypair(path);
  const kp = Keypair.generate();
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  console.log(`created ${path} (devnet only)`);
  return kp;
}

/**
 * mUSDC: pm-AMM faucet (5 claims / IP / day, 1 / wallet / hour: only called when actually low).
 * SOL: the faucet's SOL drip is off/dry when its authority is under its 2 SOL reserve, and the public
 * RPC airdrop returns 410 Gone, so the keeper is funded by hand at https://faucet.solana.com and lends
 * SOL to the traders (topUpSol). The RPC airdrop is still tried for the keeper in case it reopens.
 */
async function fund(c: SoldingPmAmm, name: string, kp: Keypair, needSol: number, needUsdc: number, role?: "player", tryAirdrop = false) {
  let b = await c.balances(kp.publicKey);
  if (b.usdc < needUsdc) {
    const r = await claimFaucet(kp.publicKey, role);
    if (r.ok) {
      await c.connection.confirmTransaction(r.signature, "confirmed");
      record(`faucet ${name}${role ? ` (role=${role})` : ""}`, r.signature, { usdc: r.amount, sol: r.sol, solSkipped: r.solSkipped });
    } else {
      record(`faucet ${name} refused`, undefined, r);
    }
    b = await c.balances(kp.publicKey);
  }
  if (b.sol < needSol && tryAirdrop) {
    try {
      const sig = await c.connection.requestAirdrop(kp.publicKey, 1 * LAMPORTS_PER_SOL);
      await c.connection.confirmTransaction(sig, "confirmed");
      record(`airdrop ${name}`, sig, { sol: 1 });
    } catch (e) {
      record(`airdrop ${name} refused`, undefined, String((e as Error).message).split("\n")[0]);
    }
    b = await c.balances(kp.publicKey);
  }
  return b;
}

async function topUpSol(c: SoldingPmAmm, from: Keypair, to: PublicKey, name: string, minSol: number) {
  const have = (await c.connection.getBalance(to)) / LAMPORTS_PER_SOL;
  if (have >= minSol) return;
  const lamports = Math.ceil((minSol - have + 0.005) * LAMPORTS_PER_SOL);
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports }));
  const sig = await sendAndConfirmTransaction(c.connection, tx, [from], { commitment: "confirmed" });
  record(`SOL top-up keeper -> ${name}`, sig, { sol: lamports / LAMPORTS_PER_SOL });
}

async function expectFail(label: string, fn: () => Promise<unknown>) {
  try {
    const sig = await fn();
    record(`UNEXPECTED SUCCESS ${label}`, String(sig));
  } catch (e) {
    const mapped = mapAnchorError(e);
    record(`expected failure: ${label}`, undefined, mapped ?? String((e as Error).message).slice(0, 160));
  }
}

const pct = (p: number) => `${(p * 100).toFixed(2)}%`;

async function main() {
  const keeperKp = loadOrCreate("keeper");
  const t1Kp = loadOrCreate("trader1");
  const t2Kp = loadOrCreate("trader2");
  const keeper = SoldingPmAmm.devnet(keeperKp);
  const t1 = SoldingPmAmm.devnet(t1Kp);
  const t2 = SoldingPmAmm.devnet(t2Kp);
  console.log(`RPC ${keeper.connection.rpcEndpoint}  program ${DEVNET.programId.toBase58()}  mUSDC ${DEVNET.usdcMint.toBase58()}`);
  console.log(`keeper  ${keeperKp.publicKey.toBase58()}\ntrader1 ${t1Kp.publicKey.toBase58()}\ntrader2 ${t2Kp.publicKey.toBase58()}`);

  console.log("\n1. funding");
  const kb = await fund(keeper, "keeper", keeperKp, 0.06, LIQUIDITY + 5, undefined, true);
  const b1 = await fund(t1, "trader1", t1Kp, 0.01, 30, "player");
  const b2 = await fund(t2, "trader2", t2Kp, 0.01, 30, "player");
  console.log({ keeper: kb, trader1: b1, trader2: b2 });
  if (kb.usdc < LIQUIDITY || kb.sol < 0.05) throw new Error("keeper underfunded (see faucet/airdrop messages above)");
  // Traders: if faucet SOL drip + airdrop both failed, the keeper lends a little SOL for fees/rent.
  await topUpSol(keeper, keeperKp, t1Kp.publicKey, "trader1", 0.01);
  await topUpSol(keeper, keeperKp, t2Kp.publicKey, "trader2", 0.01);

  const start = { keeper: await keeper.balances(keeperKp.publicKey), t1: await t1.balances(t1Kp.publicKey), t2: await t2.balances(t2Kp.publicKey) };

  console.log("\n2. create market");
  const now = Math.floor(Date.now() / 1000);
  const spec: FundingMarketSpec = {
    id: `E2E-SOL-hyperliquid-gt10-${new Date(now * 1000).toISOString().replace(/[-:]/g, "").slice(0, 13)}Z-${now}`,
    venue: "hyperliquid",
    asset: "SOL",
    strikeApr: 0.1,
    windowStart: now,
    windowEnd: now + DURATION,
    question: "[E2E test] Will SOL funding (Hyperliquid) TWAP be > 10% APR?",
  };
  const created = await keeper.createMarket(spec, LIQUIDITY);
  record("createMarket (initialize_market + deposit_liquidity)", created.signature, { market: created.market.toBase58(), marketId: created.marketId, spec: spec.id });
  const again = await keeper.createMarket(spec, LIQUIDITY);
  record("createMarket re-run is idempotent", undefined, { created: again.created, same: again.market.equals(created.market) });
  const market = created.market;
  let v = await keeper.getMarket(market);
  console.log(`  name "${v.name}"  endTs ${new Date(v.endTs * 1000).toISOString()}  YES ${pct(v.yesPrice)}  app ${v.appUrl}`);

  console.log("\n3. trades");
  const q = await t1.quote(market, "usdcToYes", 20);
  record("quote trader1 20 mUSDC -> YES", undefined, q);
  const buyYes = await t1.buy(market, "YES", 20);
  record("trader1 buy YES 20 mUSDC", buyYes.signature, { out: buyYes.quote.out / 1e6, fee: buyYes.quote.fee / 1e6 });
  record("price after YES buy", undefined, { yes: pct((await t1.getPrices(market)).yes) });
  const buyNo = await t2.buy(market, "NO", 10);
  record("trader2 buy NO 10 mUSDC", buyNo.signature, { out: buyNo.quote.out / 1e6, fee: buyNo.quote.fee / 1e6 });
  record("price after NO buy", undefined, { yes: pct((await t2.getPrices(market)).yes) });
  const sell = await t1.sell(market, "YES", 5);
  record("trader1 sell 5 YES", sell.signature, { usdcOut: sell.quote.out / 1e6, fee: sell.quote.fee / 1e6 });
  record("positions", undefined, { t1: await t1.positions(market, t1Kp.publicKey), t2: await t2.positions(market, t2Kp.publicKey) });

  console.log("\n4. keeper listing");
  const mine = await keeper.listMarkets();
  record("listMarkets(keeper)", undefined, { count: mine.length, includesNew: mine.some((m) => m.address === market.toBase58()) });

  console.log("\n5. access control before / at expiry");
  await expectFail("keeper resolve before endTs", () => keeper.resolve(market, OUTCOME));
  v = await keeper.getMarket(market);
  const waitMs = Math.max(0, (v.endTs + 3) * 1000 - Date.now());
  console.log(`  waiting ${Math.round(waitMs / 1000)} s for endTs...`);
  await sleep(waitMs);
  // the cluster clock can lag wall clock by a few seconds
  await expectFail("trade after endTs (client quote guard)", () => t2.buy(market, "NO", 1));
  await expectFail("non-authority (trader1) resolve", () => t1.resolve(market, OUTCOME));

  console.log("\n6. resolve");
  let resolveSig: string | undefined;
  for (let i = 0; i < 6 && !resolveSig; i++) {
    try {
      resolveSig = await keeper.resolve(market, OUTCOME);
    } catch (e) {
      const m = mapAnchorError(e);
      if (m?.name !== "MarketNotExpired") throw e;
      await sleep(5000);
    }
  }
  record(`keeper resolve ${OUTCOME}`, resolveSig);
  v = await keeper.getMarket(market);
  record("market after resolve", undefined, { resolved: v.resolved, winner: v.winner, yesPrice: v.yesPrice });

  console.log("\n7. redeem");
  for (const [name, c] of [["trader1", t1], ["trader2", t2], ["keeper", keeper]] as const) {
    const sigs = await c.redeem(market);
    sigs.forEach((s, i) => record(`${name} redeem #${i + 1}`, s));
    if (!sigs.length) record(`${name} redeem: nothing to claim`);
  }

  console.log("\n8. balances (start -> end)");
  const end = {
    keeper: await keeper.balances(keeperKp.publicKey, market),
    t1: await t1.balances(t1Kp.publicKey, market),
    t2: await t2.balances(t2Kp.publicKey, market),
  };
  for (const k of ["keeper", "t1", "t2"] as const) {
    console.log(`  ${k}: mUSDC ${start[k].usdc} -> ${end[k].usdc} (${(end[k].usdc - start[k].usdc).toFixed(6)}), SOL ${start[k].sol.toFixed(5)} -> ${end[k].sol.toFixed(5)}, left YES ${end[k].yes} NO ${end[k].no}`);
  }

  mkdirSync(join(__dirname, "..", "runs"), { recursive: true });
  const out = join(__dirname, "..", "runs", `e2e-${now}.json`);
  writeFileSync(out, JSON.stringify({ spec, market: market.toBase58(), marketId: created.marketId, outcome: OUTCOME, wallets: { keeper: keeperKp.publicKey.toBase58(), trader1: t1Kp.publicKey.toBase58(), trader2: t2Kp.publicKey.toBase58() }, start, end, log }, null, 2));
  console.log(`\nG1 e2e OK. log: ${out}`);
}

main().catch((e) => {
  console.error("E2E FAILED:", mapAnchorError(e) ?? e);
  if (log.length) console.error(JSON.stringify(log, null, 2));
  process.exit(1);
});
