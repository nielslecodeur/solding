// Dev helper (DEVNET): send mUSDC from a test keypair file to a wallet (used when the faucet's IP quota is spent).
//   npx tsx scripts/send-musdc.ts <keyfile> <to> <amount>
import { readFileSync } from "node:fs";
import { Keypair, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { makeConnection, serverRpcUrl } from "../lib/rpc";
import { MUSDC_PK, toRaw } from "../lib/pmamm";
import { keypairSigner, sendAndConfirm } from "../lib/trade";
(async () => {
  const [keyfile, to, amount] = process.argv.slice(2);
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyfile, "utf8"))));
  const dest = new PublicKey(to);
  const from = getAssociatedTokenAddressSync(MUSDC_PK, kp.publicKey);
  const toAta = getAssociatedTokenAddressSync(MUSDC_PK, dest);
  const sig = await sendAndConfirm(makeConnection(serverRpcUrl()), keypairSigner(kp), [
    createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, toAta, dest, MUSDC_PK),
    createTransferCheckedInstruction(from, MUSDC_PK, toAta, kp.publicKey, toRaw(Number(amount)), 6),
  ]);
  console.log("sent", amount, "mUSDC", sig);
})();
