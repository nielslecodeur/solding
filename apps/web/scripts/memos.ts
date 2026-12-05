// Dev helper: memos in an address's recent signatures (devnet, read only).
import { PublicKey } from "@solana/web3.js";
import { makeConnection, serverRpcUrl } from "../lib/rpc";
(async () => {
  const sigs = await makeConnection(serverRpcUrl()).getSignaturesForAddress(new PublicKey(process.argv[2]), { limit: Number(process.argv[3] || 20) });
  for (const s of sigs) console.log(s.signature.slice(0, 10), s.blockTime, s.memo ?? "");
})();
