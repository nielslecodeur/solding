// Dev helper: SOL + mUSDC of the given addresses (devnet, read only).
import { PublicKey } from "@solana/web3.js";
import { makeConnection, serverRpcUrl } from "../lib/rpc";
import { fetchPortfolio } from "../lib/trade";
(async () => {
  const c = makeConnection(serverRpcUrl());
  for (const a of process.argv.slice(2)) {
    const p = await fetchPortfolio(c, new PublicKey(a));
    console.log(a, "SOL", p.sol, "mUSDC", p.usdc, "tokens", Object.keys(p.tokens).length);
  }
})();
