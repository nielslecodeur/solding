# Web app: real data integration (apps/web)

State on Sat 2026-12-05. The web app (Next.js 16, `apps/web`) now reads **real** data: pm-AMM markets on Solana
**devnet** created by the keeper, live funding from the venue APIs, and resolution proofs recomputed on the fly. It
sends **real** trades (buy, sell, redeem) signed by a connected wallet or a burner keypair. Everything is devnet,
play money (mUSDC).

## What is real, what is mocked

| Feature | Source | Notes |
|---|---|---|
| Market list + market page | pm-AMM accounts with `authority = keeper` (`8GTg…4bwe`), one `getProgramAccounts` (size 443 + memcmp authority), cached 20 s | Spec attached by regenerating the keeper lineup (`lib/lineup.ts`, copy of `packages/keeper/src/{config,specs}.ts`) and matching `marketId = u48(sha256("solding:" + specId))`; fallback: parse the on-chain name with `windowStart = endTs`. Markets not from the lineup (e.g. the old e2e market `5Z57…`) are hidden. Keeper `TEST-…` 1 h self-test markets are hidden unless `SHOW_TEST_MARKETS=1`. |
| Price (implied probability) | pm-AMM curve, reserves rescaled to now (Spark's `pm-amm-helpers.ts`) | Server snapshot + client refresh every 20 s on the market page. |
| Status | `open` = now < `endTs` (= windowStart); `closed` = window running / awaiting resolution; `resolved` = on-chain `resolved` | |
| Volume / trades | Incremental scan of the keeper's mUSDC ATA `TuiD…GJAR`: every swap pays the 1 % creator fee there, so its signatures list every trade on every keeper market | Non-blocking (stale-while-revalidate, ≤ 1.5 s wait on a cold instance), max 60 new txs / minute, 3 at a time (public devnet 429s on `getTransaction`). |
| Live funding table | Phoenix (markets) + Pacifica + Hyperliquid (comparison), public APIs, server-side | Predicted rate cached 60 s, 15-day settled history cached 5 min per venue/asset (1 call each). |
| Funding chart | Phoenix settled history (same cache) + current predicted point | |
| Resolution / proofs | Samples **recomputed** from the Phoenix API (`lib/funding/*`, copy of `packages/funding`), canonical JSON byte-identical to the keeper; memo `solding:v1:<specId>:<YES\|NO>:<twap>:<sha256>` found in the keeper's signatures (`getSignaturesForAddress` returns memo text, 1 call) | Works on Vercel (no local files). Shows recomputed sha256, memo sha256, match ✓/✗, tx link. `/api/proof/<specId>` serves the exact hashed bytes (`curl -s … \| sha256sum`). |
| Trades | `lib/trade.ts`: `swap` (buy YES/NO, sell), `claim_winnings` (redeem) via `@pm-amm/sdk` instruction builders | Signed by the connected wallet (`signTransaction`, Solflare / any Wallet Standard wallet) or the burner keypair. Exact quotes (2 % fee, post-trade price). Real tx signatures with explorer links. |
| Balances / positions | `getBalance` + `getParsedTokenAccountsByOwner` (2 calls), YES/NO mints derived per market | Refreshed every 30 s and after each trade. Positions are on-chain (no localStorage). |
| Burner wallet | Keypair in `localStorage` (`solding.burner.v2`) | mUSDC from Spark's faucet **called from the browser**; SOL from our `/api/sponsor`. |
| Hedge calculator | Real open markets + live rates | Falls back to the indicative model when no market matches. |
| Mock | `NEXT_PUBLIC_DATA_SOURCE=mock` | Old deterministic mock (offline dev), trades simulated. |

## Funding a burner

- **mUSDC: Spark faucet from the browser.** `OPTIONS https://pm-amm-devnet.vercel.app/api/faucet` answers
  `Access-Control-Allow-Origin: *` (tested 2026-12-05), so the browser calls it directly with `{wallet, role: "player"}`
  and each visitor spends **their own IP quota** (1,000 mUSDC per wallet per hour, ~5 claims per IP per day). No
  server-side faucet proxy is needed. The faucet pays the token-account rent, so a 0-SOL wallet can receive.
- **SOL: Solding sponsor (`POST /api/sponsor {wallet}`).** Spark's SOL drip is empty, so we send **0.01 SOL** from a
  dedicated devnet sponsor wallet `G327LiVJSqWVcPzSJiNH9ra5a7rDUxe13FsfgENx9RK3` (key at
  `~/.config/solding/devnet-sponsor.json`, outside the repo; funded with 0.5 SOL from the keeper, tx
  `5UsWwZTBcsuJGCvuasHMEtTmsYkoCSDN8zt7qiMX6iaLYKN1NRp7qGBXbPrGyFgEUokwYDcxADvmW5nWzpWG5EZ2`). 0.5 SOL ≈ 50 burners.
  Limits: only wallets with < 0.005 SOL; **once per wallet** (durable: the transfer carries a memo
  `solding:sponsor:v1`, checked in the wallet's history); 3 wallets per IP per 24 h and 60 per hour overall
  (in memory, per server instance, best effort on Vercel); same-origin requests only; refuses below a 0.05 SOL
  reserve. `GET /api/sponsor` shows the sponsor address and balance.
- 0.01 SOL covers fees plus the YES/NO token accounts (≈ 0.002 SOL each) of the first trades on ~2 markets.
- Wallet users (Solflare, Phantom… set to **devnet**) get "Get 1,000 mUSDC" / "Get devnet SOL" buttons when low.

To recreate the sponsor (or top it up once): `cd apps/web && npx tsx scripts/setup-sponsor.ts [--fund 0.5]`
(creates the key if missing, funds it from the keeper only if it holds < 0.1 SOL, writes `SPONSOR_SECRET_KEY` into
`.env.local`; never prints the secret).

## RPC

- `RPC_URL` (server, private): reads, sponsor transfers, and the **`/api/rpc` proxy**. Default: public devnet.
- `NEXT_PUBLIC_RPC_URL` (optional): if empty, browsers use `/api/rpc` (method allowlist, ≤ 30 per batch, 64 KB), so
  a keyed RPC (Helius…) never reaches the client bundle.
- Every connection retries 429 / 5xx / network errors with exponential backoff + jitter (honors `Retry-After`).
  No websockets: confirmations are polled with `getSignatureStatuses`, which also keeps the proxy simple.
- Call budget: market list = 1 `getProgramAccounts` / 20 s per server instance; a trade = 1 `getMultipleAccounts`
  (market + 5 token accounts) + 1 blockhash + 1 send + status polls; a page with a wallet = 2 calls / 30 s.
- Mainnet URLs are refused (`assertDevnet`). **Recommended for the demo: a free Helius devnet URL in `RPC_URL`**:
  the public endpoint 429s quickly (`getTransaction` in particular, which only affects the volume column).

## Environment variables

See `apps/web/.env.example` (no secrets in it).

| Var | Where | Purpose |
|---|---|---|
| `RPC_URL` | server | Devnet RPC (keyed OK). Default `https://api.devnet.solana.com`. |
| `NEXT_PUBLIC_RPC_URL` | client (build time) | Optional direct RPC for browsers; leave empty to use `/api/rpc`. |
| `SPONSOR_SECRET_KEY` | server, **secret** | JSON byte array of the devnet sponsor key. Unset = sponsor disabled. |
| `SPONSOR_AMOUNT_SOL`, `SPONSOR_PER_IP_PER_DAY`, `SPONSOR_GLOBAL_PER_HOUR` | server | Optional knobs (0.01 / 3 / 60). |
| `NEXT_PUBLIC_DATA_SOURCE` | build time | `mock` = offline mock + simulated trades. |
| `NEXT_PUBLIC_KEEPER_AUTHORITY` | build time | Market authority to list (default keeper `8GTg…4bwe`). |
| `SHOW_TEST_MARKETS` | server | `1` = also list the keeper's `TEST-…` self-test markets. |

## Run locally

```bash
cd apps/web
npm install
npm test                 # hash compatibility with packages/funding + keeper artifacts (ONLINE=0 to skip API calls)
npm run build && npm run start   # http://localhost:3000
```

## Deploy on Vercel (not done; instructions only)

1. New project from the GitHub repo, **Root Directory = `apps/web`** (framework auto-detected: Next.js; the app is
   standalone, `next.config.ts` pins the Turbopack root, no workspace needed).
2. Environment variables (Production + Preview): `SPONSOR_SECRET_KEY` (mark as Sensitive), `RPC_URL` (Helius devnet
   URL recommended). Leave `NEXT_PUBLIC_RPC_URL` empty. Do not set `NEXT_PUBLIC_DATA_SOURCE`.
3. Node 20.9+ (default Node 22/24 is fine). Deploy. Smoke test: `/`, a market page, `/proofs`, `GET /api/sponsor`.
4. Nothing reads local files at runtime: the proofs are recomputed from the Phoenix API and the memo is read from chain.
   In-memory caches and rate limits are per function instance (fine for a demo).

## Hash compatibility (proofs on Vercel)

`apps/web/test/canonical.test.ts` (`npm test`):

1. canonical JSON of an archived 24 h Phoenix SOL window is **byte-identical** to the lines written by
   `packages/funding` (`data/samples/phoenix-SOL.jsonl`), and the sha256 matches;
2. same `canonicalJson` / `computeResolution` output as `packages/funding`'s own code on its Phoenix fixture;
3. recomputing that window from the **live Phoenix API** with the web adapter gives the archived hash;
4. for every keeper artifact in `packages/keeper/data/resolutions/*.samples.json`: our canonical JSON == file bytes,
   sha256(file) == published `samplesSha256`, and the web recomputation from the Phoenix API gives the same hash.

## End-to-end verification (local `npm run build && npm run start`, headless Edge, fresh profile)

All signatures on devnet: `https://explorer.solana.com/tx/<sig>?cluster=devnet`.

**Run 2 (17:21-17:30Z), fresh burner `EZ6moZ1DPXn9eN4wthtQeJVytsG9xevKsuLytbS3SzpC`, real keeper market
`SOL-phoenix-gt10.95-20261206T0000Z-6h`** (trading until 2026-12-06 00:00Z):

| Step | Result | Tx |
|---|---|---|
| "Try with a burner wallet": keypair created in the browser, faucet called from the browser | refused: `429 The faucet hit its daily cap` (this machine's IP had used its 5 claims; see run 1 for a successful browser claim) | - |
| Same click: `/api/sponsor` | +0.01 SOL | `5rqjJdxHa2zYRzkGnjMZWTtj5CizJRMKX88hLBhuP4L9t1hjFEKa8MGAZ5fgMEgZrcMVsZMm8WZncjwfSYfbEn7k` |
| mUSDC stand-in for the faucet: 100 mUSDC from the devnet test wallet trader2 (`scripts/send-musdc.ts`) | burner shows `100 mUSDC · 0.010 SOL` (read from chain) | `5EXvsZyCsJG3QpvXi1fzpMLVF55rKqTwJ9FpKh6acgiXVCswkpo9UkcEtkf9nvie4vrctFXWGZfeSPGBp4zKVxXW` |
| Buy YES 20 mUSDC in the UI (burner signs) | 62.70 YES, fee 0.40, YES 32 % → 35 % | `3jNC8dJrHpYMY41LUyrkf8cVDFPq93RNyTxxJHZYWTxvJADLKV4SpEyacEF6sShMMwK2iaEUbSCaZZ93FDQ2MsR5` |
| Position read back from chain | `62.70 YES · 0.00 NO`, balance `80 mUSDC · 0.008 SOL` | - |
| Sell 5 YES in the UI | 1.68 mUSDC | `gfTbQmwtsmC9JzCU1o5EF8a9Qyb1RfAUYvGj4xJHpf1GENPot52CG2zaKwryJvwYwMGKRcXZ2vsAqhj6qSByp9Z` |
| Position after sell | `57.70 YES · 0.00 NO` | - |
| Home page volume column (keeper fee-ATA scan) | `$22 vol · 2 trades` | - |

**Run 1 (14:59-15:05Z)**: onboarding of a fresh burner `6n4TH5XrmXNp877sB4DpwxR7HWB6Q6nVqa9ciw5vw1k5` fully in
the browser: Spark faucet +1,000 mUSDC `Pju7Rba5RiY8kwJPmxRVmJ639qaKUgpE3EPUXcE8f2M5fGgCGszP9nmbMdNgWpUm2G9ye5i6XHjkVYnVuiAdhRf`,
sponsor +0.01 SOL `5QwF7rrP1hir9nXguVZPu6vhorpLtwsdj5VvtYh3Nd2qrxYcxYEURyZtaSnSXYBYxkZz4hST1K4URW7h7DYUbLE9`
(the headless context then closed, so its key is gone). Trades on the real market
`SOL-phoenix-gt10.95-20261205T1800Z-6h` (`HhCi5pNeUxXcHXZqq4HEEUgmpRNtqd98YFKQjYtJUAq8`) with the devnet test wallet
trader1 loaded as the burner: buy YES 25 → 77.59 YES
`5Ki28mUvkf3yVn7Fcw2do9giRt5chrrbU12v1n6arPL4zMV6m3EqvC5bG31QSwGqFvSw2vY7wpmE6NcYoh7A8QLG`, sell 5 YES
`33xfponwbNfXuPehkSW7vS2HYaFCWj6fMxJRpyPynHavpzGDFjo1z7NvjV244NZZGPEjQSpAVjYD6fBMkVVvB1zy`.

**Redeem (17:27Z)**: trader1 (as burner) bought 3 mUSDC YES + 3 mUSDC NO on the keeper self-test market
`TEST-SOL-phoenix-gt10.95-20261205T1600Z-1h` (`8YUxcwiyNwUt3BUoXJFjusMeJX7uL1q3UYT5AEtCKo7o`, via the same
`lib/trade.ts` from `scripts/sim-buy.ts`: `21WengBFnVj51jSDgei59j3Jcf5qksXhQFRvbiKwrkVBRAhEZ4LXHpv2tYHGQkWZ5cLK9e2FLtGPB8FZRjZiTcTQ`,
`56nmdnNzQazBiz41fKtxq7mznftCF47FPDYEbYbvVANcahY68x714rYDeLvUU1SEwymvGhPa9gp9748dcqptvSd5`). After the keeper
resolved it YES, the UI "Redeem" button: `5.58 YES · 6.18 NO` → `0 · 0`, +5.58 mUSDC,
`23AaXwN9dPPqumczXRvWFXtig95RbV9kY2fnTKoGr4jjxYFhTAcsW3fTKbp3HUP19ZxuyiN2aikZ3A6UKgziVQeL`.

**Proofs (with `SHOW_TEST_MARKETS=1`)**: both resolved keeper test markets show on `/proofs` with the samples
recomputed from the Phoenix API, **✓ match** against the memo, and the resolve tx:

| Market | TWAP | Outcome | sha256 (recomputed = memo = keeper file) | Resolve tx |
|---|---|---|---|---|
| `TEST-SOL-phoenix-gt10.95-20261205T1500Z-1h` | 11.0814 % | YES | `c700b4f83d124a08a82725ec40ecb35d127df36e89aad409027e09214e5157a8` | `euWD2WJt7NhqQVP3m5GTnY1SNNQJtWbiFHaBEx4dW3UJMfVgTwbD1LSiWHrzf6XT8pggys7V6Xh35p3TvySXE47` |
| `TEST-SOL-phoenix-gt10.95-20261205T1600Z-1h` | 11.3179 % | YES | `25fc97a993079f7f3cd8df26c18499eaa37419c9ad102cf842a3cf184b467a13` | `CmTNQbA2L8Q6GZKrq5j9vjbWRQUhHxhzbaJHcNbLGW9Q55UzVJAHkLzae96ur8EF8CpS2AtPQDXgSr83mLCJX3b` |

`curl -s localhost:3000/api/proof/TEST-SOL-phoenix-gt10.95-20261205T1500Z-1h | sha256sum` gives `c700b4f8…57a8`, and
`npm test` checks both keeper artifacts byte for byte (and against a live recomputation).

## Open issues

- **Faucet quota**: this machine's IP spent its 5 daily faucet claims (3 by the pmamm e2e, 2 by the web e2e run 1);
  at 17:21Z the faucet answered `429 daily cap` (retry in ~46 min). The keeper shares that IP quota. On Vercel, the
  browser call means each visitor uses their own IP quota, so this only affects testing from this machine. If a
  visitor's IP is capped, the burner gets SOL but no mUSDC and the UI shows the faucet message.
- The faucet's own SOL drip is still empty, so every burner costs the sponsor 0.01 SOL (balance ~0.47 SOL after 3).
- In-memory rate limits / caches are per Vercel instance (no KV). The durable once-per-wallet check is on-chain.
- A Wallet-Standard wallet must be switched to devnet by the user (the app cannot force it); signing works either way
  because the app sends the transaction itself.
- Volume counts swaps that paid the creator fee (all buys/sells); fee-free YES↔NO swaps are not counted.
- Proofs rely on the Phoenix history API being up; if it is down, the page falls back to the memo values and says so.
