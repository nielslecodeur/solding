// JSON-RPC proxy to the server's RPC_URL (devnet), so a keyed RPC URL never reaches the browser and the browser
// shares one rate-limit budget with retries. Only the methods the app uses are forwarded.
import { retryingFetch, serverRpcUrl } from "@/lib/rpc";

export const dynamic = "force-dynamic";

const ALLOWED = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getBalance",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getLatestBlockhash",
  "getBlockHeight",
  "getSlot",
  "getSignatureStatuses",
  "getSignaturesForAddress",
  "getTransaction",
  "sendTransaction",
  "simulateTransaction",
  "getMinimumBalanceForRentExemption",
  "getFeeForMessage",
  "isBlockhashValid",
  "getEpochInfo",
  "getVersion",
  "getGenesisHash",
  "getHealth",
]);
const MAX_BODY = 64 * 1024;
const MAX_BATCH = 30;

type RpcReq = { jsonrpc?: string; id?: unknown; method?: string };

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: "body too large" }, { status: 413 });
  let body: RpcReq | RpcReq[];
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const list = Array.isArray(body) ? body : [body];
  if (list.length === 0 || list.length > MAX_BATCH) return Response.json({ error: "bad batch size" }, { status: 400 });
  const bad = list.find((r) => !r || typeof r.method !== "string" || !ALLOWED.has(r.method));
  if (bad) return Response.json({ jsonrpc: "2.0", id: bad?.id ?? null, error: { code: -32601, message: `method not allowed: ${bad?.method}` } }, { status: 403 });

  const upstream = await retryingFetch(serverRpcUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: text,
    signal: AbortSignal.timeout(25_000),
  });
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
