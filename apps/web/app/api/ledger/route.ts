// Ledger of one trader on Solding markets (cost basis + past bets for "My bets"). Read-only, server-side cache
// (lib/leaderboard.ts); answers within ~2.5 s even when the RPC is slow (then `warm: false`).
import { after } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { ledgerFor, ledgerSettled } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner") ?? "";
  try {
    new PublicKey(owner);
  } catch {
    return Response.json({ error: "bad owner" }, { status: 400 });
  }
  const res = await ledgerFor(owner).catch(() => ({ warm: false, updatedAt: null, entries: [] }));
  after(() => ledgerSettled());
  return Response.json(res, { headers: { "cache-control": "no-store" } });
}
