// One-off: create the devnet SOL sponsor key (outside the repo), fund it from the keeper ONCE, and write
// SPONSOR_SECRET_KEY into apps/web/.env.local (gitignored). Never prints the secret. DEVNET ONLY.
//   npx tsx scripts/setup-sponsor.ts [--fund 0.5]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";

const DIR = process.env.SOLDING_KEY_DIR ?? join(homedir(), ".config", "solding");
const SPONSOR = join(DIR, "devnet-sponsor.json");
const KEEPER = join(DIR, "devnet-keeper.json");
const ENV_LOCAL = resolve(__dirname, "..", ".env.local");
const rpc = process.env.RPC_URL || "https://api.devnet.solana.com";
if (!/devnet/.test(rpc)) throw new Error("devnet only");

const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));

(async () => {
  mkdirSync(DIR, { recursive: true });
  if (!existsSync(SPONSOR)) writeFileSync(SPONSOR, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  const sponsor = load(SPONSOR);
  console.log("sponsor", sponsor.publicKey.toBase58());

  const c = new Connection(rpc, "confirmed");
  const fundArg = process.argv.indexOf("--fund");
  if (fundArg > 0) {
    const amount = Number(process.argv[fundArg + 1]);
    if (!(amount > 0 && amount <= 0.5)) throw new Error("--fund must be in (0, 0.5]");
    const bal = (await c.getBalance(sponsor.publicKey)) / LAMPORTS_PER_SOL;
    if (bal >= 0.1) console.log(`sponsor already holds ${bal} SOL, not funding again`);
    else {
      const keeper = load(KEEPER);
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: sponsor.publicKey, lamports: Math.round(amount * LAMPORTS_PER_SOL) }));
      const sig = await sendAndConfirmTransaction(c, tx, [keeper], { commitment: "confirmed" });
      console.log(`funded ${amount} SOL from keeper ${keeper.publicKey.toBase58()}: ${sig}`);
    }
  }
  console.log("sponsor balance", (await c.getBalance(sponsor.publicKey)) / LAMPORTS_PER_SOL, "SOL");

  // .env.local: replace or append SPONSOR_SECRET_KEY (JSON byte array, same format as solana-keygen files).
  const line = `SPONSOR_SECRET_KEY=${JSON.stringify(Array.from(sponsor.secretKey))}`;
  const prev = existsSync(ENV_LOCAL) ? readFileSync(ENV_LOCAL, "utf8") : "";
  const next = /^SPONSOR_SECRET_KEY=.*$/m.test(prev) ? prev.replace(/^SPONSOR_SECRET_KEY=.*$/m, line) : prev + (prev && !prev.endsWith("\n") ? "\n" : "") + line + "\n";
  writeFileSync(ENV_LOCAL, next, { mode: 0o600 });
  console.log("wrote SPONSOR_SECRET_KEY to", ENV_LOCAL);
})();
