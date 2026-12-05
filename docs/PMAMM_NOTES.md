# pm-AMM integration notes (G1)

Verified on Solana **devnet** on Sat 2026-12-05 by `packages/pmamm/scripts/e2e-devnet.ts`.
Sources read: the builder kit (`predict-pm-amm.dev/hackathon.md`), the SDK reference (`llms.txt`), the on-chain
reference (`doc/api-reference.md`), `DEVNET.md`, the faucet route source (`app/src/app/api/faucet/route.ts`), and
the SDK 0.2.0 build (`node_modules/@pm-amm/sdk/dist`).

## G1 verdict

**PASS.** On devnet, programmatically (no UI), the keeper created a funding-style market with an absolute
`endTs`, two other wallets bought YES and NO (and one sold), the keeper resolved it after `endTs`, and all three wallets
redeemed. Access control behaves as documented (early resolve and non-authority resolve both rejected). The only
blocker found is **devnet SOL** (faucet SOL drip dry, RPC airdrop closed): worked around with faucet.solana.com, but it
matters for burner wallets in the web app (see "Funding wallets").

## How to run

```bash
cd packages/pmamm
npm install
npm run typecheck
npm run e2e        # ~8 min; env: SOLDING_KEY_DIR (default ~/.config/solding), RPC_URL, E2E_OUTCOME=YES|NO, E2E_DURATION=360
```
Keys `devnet-keeper.json`, `devnet-trader1.json`, `devnet-trader2.json` are created in `~/.config/solding/` on first run.
The keeper needs >= 0.06 SOL and >= 105 mUSDC (it has ~4.9 SOL left after this run). mUSDC is claimed from the faucet
only when a wallet is below its need (5 claims / IP / day).

## Constants (verified)

| | |
|---|---|
| Program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (same id on mainnet with real USDC: always pass the devnet mint + devnet RPC) |
| Collateral | mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, 6 decimals |
| SDK | `@pm-amm/sdk@0.2.0` (peer deps `@solana/web3.js@^1.98`, `@anchor-lang/core@^1`, `@solana/spl-token@^0.4`) |
| Market account size | 443 bytes (filter on it; ~46 old-layout test markets on devnet) |
| Reference app | `https://pm-amm-devnet.vercel.app/market/<numeric marketId>` (routes by id, not PDA) |

## Instructions used (binary market)

| Step | On-chain instruction | Our wrapper (`packages/pmamm/src/client.ts`) |
|---|---|---|
| create | `initialize_market(market_id, end_ts, name, initial_price_bps)` + `deposit_liquidity(amount)` in **one tx** (1.4M CU) | `createMarket(spec, initialLiquidityUsdc)` |
| buy | `swap(UsdcToYes / UsdcToNo, amount_in, min_output)` | `buy(market, "YES"/"NO", usdc)` |
| sell | `swap(YesToUsdc / NoToUsdc, ...)` (works until `endTs`) | `sell(market, side, tokens)` |
| resolve | `resolve_market(Side)`: authority only, after `end_ts` | `resolve(market, "YES"/"NO")` |
| redeem | `claim_lp_residuals()` (if LP) then `claim_winnings()` | `redeem(market)` |
| read | `Market` account; price = `Phi((y - x) / L_eff)` with reserves rescaled to now | `getMarket`, `getPrices`, `quote`, `listMarkets(authority)` |

Not used yet but available: `redeem_pair` (burn 1 YES + 1 NO -> 1 mUSDC, any time), `withdraw_liquidity` (LP exit
before resolution), `YesToNo`/`NoToYes` swaps (fee-free), commitment vaults, bet vaults, groups.

### Wrapper design choices

- **Deterministic market id**: `marketId = first 6 bytes of sha256("solding:" + spec.id)` (u48, same range as the
  SDK's `randomU48`). The PDA is derivable from the spec id alone (`marketAddressFor(spec)`), so the keeper needs no DB
  to find its markets, and `createMarket` is idempotent (re-run returns the existing market; verified).
- **Absolute endTs**: we build `initialize_market` ourselves with `end_ts = spec.windowEnd`; the SDK's
  `send.createMarket` only takes a relative `durationSecs` and a random id.
- **Name**: `spec.question` if it is <= 64 bytes, otherwise a compact form
  (`SOL phoenix funding 24h TWAP>10% APR? 12-06 17:00Z`).
- **Listing**: one `getProgramAccounts` with `dataSize = 443` + `memcmp(authority @ offset 8)`.
- **Quotes**: `src/pm-amm-helpers.ts` is Spark's helper copied verbatim (exact quotes incl. 2% fee, reserves rescaled to
  now). `minOutput` = quote - 1% by default.
- CommonJS on purpose (no `"type": "module"`): the SDK's ESM build breaks under raw Node on the `BN` import. Run with
  `tsx`; Next.js bundles fine.

## Economics and limits

- **Initial liquidity**: no on-chain minimum found, but a market with `l_zero = 0` cannot trade, so seed it in the
  creation tx. First deposit sets `max(x, y) = deposit` at the seed price (solvency rule) and gives 1 LP share per
  mUSDC. **Depth is thin**: with 100 mUSDC seeded at 50 %, a 20 mUSDC YES buy moved the price 50.00 % -> 55.88 %
  (37.02 YES received). Plan 500-1,000 mUSDC per market for the demo (the keeper can claim 1,000 mUSDC/h).
- **Liquidity decays** as `L_eff = L0 * sqrt(T - t)`: depth shrinks toward `endTs`, and the LP's leftover reserves are
  released continuously (claimable via `claim_lp_residuals`). Price impact grows near expiry.
- **Fees**: 2 % on the USDC leg of every buy/sell (off the input on a buy, off the output on a sell); YES<->NO swaps
  free; `redeem_pair` and `claim_winnings` free. Split 50 % protocol DAO (`4qXyczAr…`) / 50 % **market creator** ->
  our keeper earns 1 % of all volume on its markets.
- **Payout**: 1 mUSDC per winning token after resolution; losing tokens burned for 0.
- **SOL cost**: creating a market (market + 2 mints + vault + Metaplex metadata + LP position rent) costs about
  0.028 (measured: 0.0278 SOL, 555k CU, for `initialize_market` + `deposit_liquidity`; the market's rent is not
  reclaimable, there is no close instruction) SOL; a trader's first trade on a market ~0.003-0.005 SOL (two token accounts).
- **Duration**: `end_ts` in `[now + 300 s, now + 50 y]` (`InvalidDuration`). Swaps are rejected once
  `now >= end_ts`; resolve is rejected before `end_ts` (`MarketNotExpired`, 6003, verified).
- **Name**: 1..64 bytes. No other metadata field on the market (no description/URL): our proofs page must hold the
  resolution rule; the market name should carry the essential question.
- **Seed price**: `initial_price_bps` 100..9900 (0 = 50/50). Seeding off 50 % needs proportionally more collateral.
- **Trading window = market lifetime**: there is no separate "trading closes" timestamp. With `endTs = windowEnd`
  people can trade during the averaging window while the TWAP is partly known (prices converge, fine for a demo; if we
  want trading to stop at `windowStart`, we would need `endTs = windowStart` and resolve later, which the program
  allows since resolution has no deadline).

## Multi-outcome

Yes: **groups** (`flows.createGroup`, 2..32 legs, each leg a binary market seeded at 1/N, resolved with one
`resolve_group(winning_leg)` + permissionless `resolve_group_leg` cascade) and **multi-outcome vaults** (2..8 legs).
Use case for us: funding buckets ("< 0 %", "0-10 %", "10-20 %", "> 20 % APR") as one group. Not tested today.

## Who can resolve

Only `market.authority` = the wallet that signed `initialize_market` (our keeper). Verified on devnet: a trader's
`resolve_market` fails with `Unauthorized` (6008). There is no oracle, no dispute window, no deadline, and **no INVALID
outcome**: a binary market must resolve YES or NO (our `FundingResolution.outcome = "INVALID"` needs a policy, see open
questions). Group legs cannot be resolved individually (`LegMustCascadeResolve`).

## Funding wallets on devnet (what actually works today)

- **mUSDC faucet** `POST https://pm-amm-devnet.vercel.app/api/faucet {"wallet": "<pubkey>", "role"?: "player"}`:
  works, 1,000 mUSDC, creates the token account (the faucet pays fee + rent, so a 0-SOL wallet can receive).
  Limits from the source: **1 claim / wallet / hour, 5 claims / IP / day**, 500 / day globally. A refused claim gives
  the quota back.
- **Faucet SOL drip: not working today.** It is skipped when the faucet authority (`EftrgEw3…`) would drop below its
  2 SOL reserve; it held 1.51 SOL, so all three claims returned `sol: 0`. Burner wallets therefore get mUSDC but **no
  SOL** right now -> they cannot pay fees. Ask Spark (@mathis_btc) to top up the faucet authority, or sponsor fees
  ourselves (see below).
- **Public RPC airdrop**: `requestAirdrop` on `api.devnet.solana.com` returns **410 Gone** ("The RPC faucet is closed
  on this cluster"). Other free public devnet RPCs need API keys or are paid.
- **What worked**: `https://faucet.solana.com` (web form, GitHub-connected limit, 2 requests / 8 h, up to 5 SOL)
  -> 5 SOL to the keeper (tx `4m5rwwKG73s3YLKTCb55yNYmaKPDzkxGvqgRRxNbnMAVRR3f5YpvwrFsCsD83RFQW2UH6vd9JuYCgsZF7wAV2Gz2`).
  The keeper then lends 0.015 SOL to each trader wallet (plain system transfer). 5 SOL ~ 100 market creations.

## Burner-wallet kit (for apps/web)

Files: `https://predict-pm-amm.dev/burner/burner.ts`, `useBurnerWallet.ts`, plus `helpers/pm-amm-helpers.ts`.
- Keypair generated in the browser, stored base58 in `localStorage` (`storageKey`, default `pm-amm-burner`: set our own,
  e.g. `solding-burner`). Export/import/reset helpers; the secret imports into Phantom.
- On load, `ensureFunded` calls the faucet with `role: "player"` when SOL < 0.003 or mUSDC < 10 (faucet allows CORS).
  Expected 1,000 mUSDC + 0.02 SOL, **but the SOL part is currently 0** (see above).
- Client: `createBurnerClient(connection, kp)` -> `PmAmmClient.fromProvider(...)` signing with the keypair (no popups).
  Trade with `client.send.swap(market, "usdcToYes", raw, minOutput(quoteSwap(m, "usdcToYes", raw)))`.
- Next.js: `"use client"`, hook creates the wallet in `useEffect` (SSR-safe); Next provides `Buffer`. One copy of
  `@solana/web3.js` only. Poll >= 15 s, batch reads (`fetchMarkets`, `getMultipleParsedAccounts`) or use our own RPC.
- **Fallback if the SOL drip stays dry**: a tiny API route on our side that sends 0.01 SOL from a sponsor key to new
  burners (rate-limited), or fee sponsorship (our server as fee payer, user partially signs). Solflare/Phantom on
  devnet as the second path.

## Devnet proof (run of 2026-12-05)

Wallets (fresh, keys in `C:/Users/niels/.config/solding/`, outside the repo):
keeper `8GTgcv2hiKyxYHevwqTKYcfJq3G7SgxDpyDiABnk4bwe`, trader1 `GBGLXrHuWNbCC5bqDnW6MjZALKjL6CpiZg9yH7RPFK6k`,
trader2 `Bf4NyQedgo1TcjoESR812HaPxsq9CaisutY17xh3Ah1n`.

Market `5Z57zWpgx1hi8PgZbXiJqz81WgRjP3wbKCQa7eayUFKm` (id 63936565632914, spec
`E2E-SOL-hyperliquid-gt10-20261205T1426Z-1796480811`, endTs 2026-12-05T14:32:51Z, 100 mUSDC seeded at 50 %),
<https://pm-amm-devnet.vercel.app/market/63936565632914>. Full log: `packages/pmamm/runs/e2e-1796480811.json`.

| Step | Result | Tx |
|---|---|---|
| faucet keeper | 1,000 mUSDC, sol 0 | `JqtTjCbhc1gTcu9YmZtQi2EHMvib81KnEE79kFxkNXPw2J6frGN4Kig9qmgfiu7BUcMxbVbuWshUbgE74yaFsXu` |
| faucet trader1 (player) | 1,000 mUSDC, sol 0 | `53N2zmLvHWXfipAVL2HqnipNvU12Vk6Y1F6V5jZBCxe9DnQ3mjCfHhPvuV3ZMnmGez5iKN8mMzDnoJLgYJeqgRWR` |
| faucet trader2 (player) | 1,000 mUSDC, sol 0 | `2BVLxp1bwgR5bkoJoukvVYv7d61oXrZE2kH5CJFCymUE1uw9ijxKTCt1AHNXokNVdaNxsmxJ2tUWUQkxxaQYWe29` |
| faucet.solana.com -> keeper | 5 SOL | `4m5rwwKG73s3YLKTCb55yNYmaKPDzkxGvqgRRxNbnMAVRR3f5YpvwrFsCsD83RFQW2UH6vd9JuYCgsZF7wAV2Gz2` |
| keeper -> trader1 | 0.015 SOL | `5eND7kRC85yUgpC64HXWjMCUAHW3fWkd2J3DL234mdHiTtA8JasBBuEu9PjmNmiq78Q8MhRcEm7fLjAToZnQg2he` |
| keeper -> trader2 | 0.015 SOL | `3Yu9hiG3ZRY34N3s9nQJfYtit7HNBWxACvLiAzUqZPb9ewCfTxYdY3WxvToiJw1YsbLjHz8vfh55Bj9JnSffTnHg` |
| createMarket (init + 100 mUSDC liquidity) | YES 50.00 % | `a3ogxiUjrDtF5UXj4MRFr1MpJXDtttYnMhJRuoTT653C75vPReCBqJZBE8naG3QsFWEZjFLUMhcFtr1f7vVxZCP` |
| createMarket re-run | idempotent (no tx) | - |
| trader1 buy YES 20 mUSDC | 37.02 YES, fee 0.40, YES -> 55.88 % | `3jJ6XuuvmAhub9fBvGkNmCh74ux3Si3bWPdYAKMZRK5UJHuN7vceu8bHf5uA2TtE7hffnqSzEeTaFNijM79ScZJe` |
| trader2 buy NO 10 mUSDC | 21.38 NO, fee 0.20, YES -> 52.44 % | `3RU7DXYRf6hMpEqVUUYAL7yd6wFf2ShD3v9GHvjzZMMUrxmfzeSoGaY2B75JpDHDwGrxT1YeT12DMUnJmiB1jnp` |
| trader1 sell 5 YES | 2.55 mUSDC, fee 0.05 | `NXKkV6whUk9tp2ukcUi6Yu6vuPPGNCLbqpZqRDEMSpahXgZztU277Pnh3f3qKkdSZtvepME2t9bZQg64csGPQc1` |
| listMarkets(keeper) | 1 market, includes the new one | - |
| keeper resolve before endTs | rejected `MarketNotExpired` (6003) | - (simulation) |
| trader1 resolve after endTs | rejected `Unauthorized` (6008) | - (simulation) |
| keeper resolve YES | resolved, winner YES | `4xbLQfUtp9piZ7HvCdXoK1bkgLp8n8BJ5wH5xUMwKMVmVUxJhaUZUJMtRNdQRc4ANPPm6wHLihayeCPm2qHnqxeW` |
| trader1 claim_winnings | 32.02 YES -> 32.02 mUSDC | `2caD4bagJgL4tPBTpGte6oyQdbZx5a3gWQHmRMd9i3LQ6ys7N6oLZwTQrm1D1k5SEuXrAhBAyENVgSzLaBeZS3jm` |
| trader2 claim_winnings | 21.38 NO burned for 0 | `4gV26yDucT9btAuNRDc8dzZKZbHLmTi6fBSgq7wwbrn4yLGJs2Kd4U5bQggQX32pWQnNnhRx5rr7p4Fr9XY764tC` |
| keeper claim_lp_residuals | LP residual YES/NO minted | `3kAVkkCj83LAHFwCjeSxkerr5ghsHcPNaJyWEPhPTcUeREFKwAGXfHRiv2aEv6fNskaD7GWgRVoeGF18BXCJxBaQ` |
| keeper claim_winnings | seed liquidity recovered | `4j6z4nrkjD1qvXmXTHUsPYDpPveYUSemM88M4Gm1qb1NUcL2A1CzhePZgYCkBkkkpxfothaCoCq9amVs95AiNt74` |

Net mUSDC: trader1 **+14.57** (bought YES, won), trader2 **-10.00** (bought NO, lost), keeper **-4.90** (LP lost to the
informed side, partly offset by its 1 % creator fee). Keeper SOL: -0.028 for the whole cycle. All wallets end with 0
YES / 0 NO. Explorer: `https://solscan.io/tx/<sig>?cluster=devnet`.

## Gotchas

- `send.swap` / `send.redeemPair` take **raw** 6-dp units; other `send.*` take human units. Our wrapper takes human
  units everywhere.
- `ix.swap` needs both the YES and NO token accounts of the user (`send.swap` creates them).
- Quote with reserves rescaled to now (`pm-amm-helpers.ts`), else `SlippageExceeded (6007)` on idle markets.
- The public devnet RPC rate-limits hard (many 429s during the run; web3.js retries them automatically). Use a
  dedicated devnet RPC (Helius free tier) for the keeper and the web app.
- Cluster time can lag wall-clock by a few seconds: the e2e retries `resolve` on `MarketNotExpired`.
- `claim_winnings` ignores its `amount` arg and settles the full balance; it burns both sides.
- The keeper's LP position: after resolution call `claim_lp_residuals` then `claim_winnings` to recover the seed
  liquidity (done by `redeem()`); `withdraw_liquidity` is refused after resolution.

## Open questions

1. INVALID resolution (missing funding data): pm-AMM has no void outcome. Options: resolve NO by rule (write it in
   RESOLUTION.md), or use bet vaults (which have a void path) instead of plain markets. Recommend: rule-based fallback
   + publish it before creating markets.
2. Faucet SOL drip is dry (authority below its 2 SOL reserve): ask @mathis_btc to refill it, otherwise burners can't
   trade without our own SOL sponsor.
3. Trading during the averaging window (endTs = windowEnd) vs closing at windowStart: product decision.
4. Liquidity per market: 100 mUSDC is too thin for visible prices; use 500-1,000.
