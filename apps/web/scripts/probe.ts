// Dev probe: keeper balance + markets on devnet (read only).
import { Connection, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { PmAmmClient, decodeName } from "@pm-amm/sdk";
const rpc = process.env.RPC_URL || "https://api.devnet.solana.com";
const c = new Connection(rpc, "confirmed");
const KEEPER = new PublicKey("8GTgcv2hiKyxYHevwqTKYcfJq3G7SgxDpyDiABnk4bwe");
const client = PmAmmClient.readOnly(c, new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"));
(async () => {
  console.log("keeper SOL", (await c.getBalance(KEEPER)) / LAMPORTS_PER_SOL);
  const ns = client.program.account as any;
  const all = await ns.market.all([{ dataSize: 443 }, { memcmp: { offset: 8, bytes: KEEPER.toBase58() } }]);
  for (const a of all) console.log(a.publicKey.toBase58(), a.account.marketId.toString(), JSON.stringify(decodeName(a.account.name)), a.account.endTs.toString(), a.account.resolved, a.account.winningSide);
  const sigs = await c.getSignaturesForAddress(KEEPER, { limit: 30 });
  for (const s of sigs) if (s.memo) console.log("memo", s.signature.slice(0, 10), s.memo);
})();
