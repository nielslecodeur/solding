// Dev helper: simulate (default) or send a buy with a devnet test key, to debug the web trade path.
//   npx tsx scripts/sim-buy.ts <keyfile> <market> <YES|NO> <usdc> [--send]
import { readFileSync } from "node:fs";
import { Keypair, Transaction } from "@solana/web3.js";
import { makeConnection, serverRpcUrl } from "../lib/rpc";
import { buy, keypairSigner } from "../lib/trade";
(async () => {
  const [keyfile, market, side, usdc] = process.argv.slice(2);
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyfile, "utf8"))));
  const c = makeConnection(serverRpcUrl());
  const send = process.argv.includes("--send");
  const signer = keypairSigner(kp);
  if (!send) {
    const orig = c.sendRawTransaction.bind(c);
    c.sendRawTransaction = (async (raw: Buffer) => {
      const tx = Transaction.from(raw);
      const sim = await c.simulateTransaction(tx);
      console.log(JSON.stringify(sim.value, null, 1));
      throw new Error("simulated only");
    }) as typeof orig;
  }
  try {
    console.log(await buy(c, signer, market, side as "YES" | "NO", Number(usdc)));
  } catch (e) {
    console.log("ERR", (e as Error).message, (e as { logs?: string[] }).logs);
  }
})();
