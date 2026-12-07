# Solding

**Funding moves. Your PnL shouldn't.** Funding insurance for Phoenix perp traders, on Solana.

[Live app](https://solding.vercel.app) · [How it works](https://solding.vercel.app/learn) ·
[Proofs](https://solding.vercel.app/proofs) · [Stats](https://solding.vercel.app/stats) ·
[Resolution rule](docs/RESOLUTION.md)

Solo entry to the Solana Foundation
[Perps & Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets)
(December 2026). Built from scratch during the hackathon (first commit 2026-12-05). Runs on Solana **devnet with play
money** (mUSDC). Nothing real is at stake.

![Solding home page: live Phoenix funding gauges for SOL, BTC and ETH-PERP next to the hero "Funding moves. Your PnL shouldn't."](docs/img/home.png)

## The problem

On a perp, the crowded side pays the other every hour to keep the price near spot. On Phoenix that is usually
**longs paying shorts**. Funding is quoted as an APR (hourly rate × 8,760). When markets are calm, Phoenix funding
sits around a **10.95% APR baseline**, but it moves hour by hour:

- **Long?** A funding spike eats your PnL, even when price goes your way.
- **Short, carry or basis?** A funding drop cuts your yield while the position stays on.

Funding dashboards show the rate. On Solana there was no simple way to hedge it.

## The product

- **One market = one line**: `SOL-PERP funding > 10.95% APR · 24h`. YES pays $1 a share if Phoenix funding
  averages above the line over the window, NO pays $1 if it doesn't.
- **YES hedges longs** (they pay when funding runs hot). **NO hedges shorts & carry** (they earn less when it drops).
  Lock the next 6 or 24 hours of SOL, BTC or ETH-PERP funding with one YES or NO.
- **Settled from Phoenix's published funding**, with a proof anyone can recompute. Trading the view (no position,
  just an opinion on funding) works on the same markets, as a secondary use.

**Worked example** (prices are examples; live prices are on each market):

| You | Risk | Hedge | If it happens |
|---|---|---|---|
| $50,000 long SOL-PERP, paying ~$15/day at the baseline | funding runs hot | 25 YES at 40¢ on "SOL-PERP funding > 10.95% APR · 24h" = $10 | collect $25, enough to cover a day at ~29% APR |
| $100,000 carry (spot SOL + short SOL-PERP), earning ~$30/day | funding collapses | 27 NO at 15¢ on "SOL-PERP funding > 10% APR · 24h" ≈ $4 | collect $27, most of the day's income |

If funding behaves, you only lose the premium.

## How it works

### Markets

Lineup ([`packages/keeper/src/config.ts`](packages/keeper/src/config.ts), details in [docs/KEEPER.md](docs/KEEPER.md)):

| series | assets | strikes (APR) | window | windows start (UTC) |
|---|---|---|---|---|
| daily | SOL, BTC, ETH | 10%, 10.95% | 24 h | 17:00 |
| 6h | SOL | 10.95% | 6 h | 00, 06, 12, 18 |

- **10.95%** is the Phoenix baseline ("will longs pay more than usual?"). **10%** sits just under it, so NO pays if
  funding dips.
- Spec ids are readable: `SOL-phoenix-gt10.95-20261207T1700Z-24h` = SOL on Phoenix, strike 10.95%, window
  2026-12-07 17:00Z → 2026-12-08 17:00Z.
- **Trading closes when the window opens** (`endTs = windowStart`), so nobody trades on a partly known average.
  The market settles about 5 minutes after the window ends.

### Pricing: Spark's pm-AMM

Every market is a binary market on [Spark's pm-AMM](https://predict-pm-amm.dev) (program
`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet). The AMM gives each market liquidity from the moment it is
created. The keeper seeds each market with 300 mUSDC at a starting price taken from the last 30 days of Phoenix
history (empirical frequency of YES, shrunk toward 50%, clamped to 10–90%). Its liquidity decays toward `endTs`, so
the seed comes back to the keeper at window start (`claim_lp_residuals` + `redeem_pair`). Integration notes:
[docs/PMAMM_NOTES.md](docs/PMAMM_NOTES.md).

### Settlement rule

Fixed before the first market was created: [docs/RESOLUTION.md](docs/RESOLUTION.md).

- Source: Phoenix's public **settled hourly** funding (`GET https://perp-api.phoenix.trade/v1/funding/{ASSET}/rates`).
  Predicted rates never count.
- `twapApr = round6(mean of the hourly rates in [windowStart, windowEnd) × 8760)`.
- **YES if `twapApr > strike` (strictly)**, otherwise NO. Equal to the strike → NO.
- **Coverage under 80%** of the hours → INVALID, which settles **NO** on-chain (the pm-AMM has no void outcome).

### Proofs

The resolve transaction carries an SPL Memo, in the same transaction as `resolve_market`:

```
solding:v1:<specId>:<YES|NO>:<twapApr 6dp>:<sha256 of the samples>
```

The keeper also commits the exact hashed bytes to
[`packages/keeper/data/resolutions/`](packages/keeper/data/resolutions/). The web app recomputes the samples from
Phoenix's API on every request and serves them at `/api/proof/<specId>`. A real example:

```bash
curl -s https://solding.vercel.app/api/proof/SOL-phoenix-gt10.95-20261207T0600Z-6h | sha256sum
# a8fef80c52117bb6cf955eb1b628ae8b26a49016d8ceb595154d060b3722c231
```

This matches the memo of resolve tx
[`5aW5bCQp…`](https://solscan.io/tx/5aW5bCQpys8XnMXDJoU3ALn6o957gQLBkTdPKh9Dpd7WGho33UbLEf5E3BHVYJH3Z2HFHWnUxWQuTqjTeUEA5tKw?cluster=devnet):
`solding:v1:SOL-phoenix-gt10.95-20261207T0600Z-6h:NO:0.108201:a8fef80c…` (6/6 hours, average 10.8201% APR, NO).
The [/proofs](https://solding.vercel.app/proofs) page shows every settled market with its recomputed hash, the memo
and a ✓ match. Full verification steps: [RESOLUTION.md §6](docs/RESOLUTION.md#6-verifying-a-resolution).

### Architecture

```mermaid
flowchart LR
    PX["Phoenix public API<br/>(settled + live funding, mainnet, read-only)"]
    subgraph GH["GitHub Actions (hourly)"]
        K["keeper<br/>packages/keeper"]
    end
    subgraph SOL["Solana devnet"]
        AMM["Spark pm-AMM program<br/>markets · trades · resolve + memo"]
    end
    subgraph VC["Vercel"]
        W["web app<br/>apps/web (Next.js)"]
        SP["/api/sponsor<br/>SOL for fees, mUSDC fallback"]
    end
    U["users<br/>wallets · practice accounts"]
    F["Spark mUSDC faucet"]

    PX -->|funding history| K
    K -->|create · recycle · resolve · redeem| AMM
    K -->|commits data/ records| GH
    PX -->|live funding, proof recompute| W
    W -->|reads markets, memos| AMM
    U -->|trades signed in browser| AMM
    U --> W
    F -->|1,000 mUSDC| U
    SP -->|0.01 SOL, $100 fallback| U
```

The keeper ([`.github/workflows/keeper.yml`](.github/workflows/keeper.yml)) runs one idempotent tick per hour:
read chain + Phoenix → resolve due markets → recycle closed ones → redeem resolved ones → claim the faucet if needed
→ create due markets → commit `packages/keeper/data` (registry, resolutions, archived samples). Every step is
check-then-act against the chain, so a rerun never duplicates anything.

## Perps-native features

![Market page: live Phoenix SOL-PERP ticker on top, then "SOL-PERP funding > 10.95% APR · 24h" with its window and countdown](docs/img/market.png)

- **My funding** ([/hedge](https://solding.vercel.app/hedge)): paste a Phoenix wallet (or connect one) and Solding
  reads its open perps on Phoenix mainnet, read-only, nothing to sign. It shows what funding cost over 24 h / 7 d,
  projects the next 24 h, and proposes a sized hedge on the matching open market. "Try with a real Phoenix trader"
  loads a real example wallet. A hedge calculator by hand (side, asset, notional, window, strike) shows the cost and a
  payoff table with and without the hedge.
- **Live Phoenix ticker**: SOL / BTC / ETH-PERP mark, 24 h change and current funding APR under the header; mark,
  index, premium, open interest and next-funding countdown on each market page (refreshed every 20 s).
- **Funding clock**: each market's window as 6 or 24 hourly slots, one per Phoenix settlement that counts. Before
  the window it previews "the last 24 h would have averaged…", during the window slots fill as Phoenix settles.
- **Practice account in one click**: a devnet keypair kept in the browser, funded with 1,000 mUSDC from Spark's
  faucet and 0.01 SOL from Solding's sponsor for fees. No wallet, no sign-up. Solflare, Phantom and any Wallet
  Standard wallet (set to devnet) work too.
- **Mobile**: on a phone browser without a wallet, "Open in Phantom / Solflare / Backpack" universal links open
  the page in the wallet's in-app browser; Android also gets the Solana Mobile Wallet Adapter.
- **Share cards**: a settled call gets an "I called it" card (`/share`, OG image from `/api/og`), checked on chain:
  only a market that actually settled on the shared side gets the winning card.
- **Leaderboard** ([/leaderboard](https://solding.vercel.app/leaderboard)): profit per account across all Solding
  markets, rebuilt from on-chain transactions. The market maker and Solding's own accounts are excluded.
- **Compare venues**: Phoenix, Pacifica and Hyperliquid funding side by side (comparison only; markets settle on
  Phoenix).

## Repository

| Path | What it is |
|---|---|
| [`packages/funding`](packages/funding) | Funding adapters (Phoenix, Pacifica, Hyperliquid), normalization, TWAP resolution and canonical hashing. CLI: `collect`, `latest`, `resolve`, `hash`. |
| [`packages/pmamm`](packages/pmamm) | Typed wrapper around `@pm-amm/sdk`: deterministic market ids, absolute `endTs`, buy/sell/resolve/redeem, devnet e2e script. |
| [`packages/keeper`](packages/keeper) | Creates, recycles, resolves and redeems the markets; `data/` holds the registry, resolution artifacts and archived samples. |
| [`packages/core`](packages/core) | Shared types (`FundingSample`, `FundingMarketSpec`, …). |
| [`apps/web`](apps/web) | Next.js app on Vercel: markets, trading, My funding, positions, leaderboard, proofs; API routes for proofs, Phoenix data, RPC proxy, sponsor, OG cards. |
| [`docs`](docs) | [Resolution rule](docs/RESOLUTION.md), [keeper](docs/KEEPER.md), [venues](docs/VENUES.md), [pm-AMM notes](docs/PMAMM_NOTES.md), [web integration](docs/WEB_INTEGRATION.md), [UX copy](docs/UX_COPY.md), [design](docs/DESIGN.md), [tester kit](docs/TESTERS.md). |

### Run locally

Node 24 (the web app alone needs Node ≥ 20.9). Each package has its own lockfile; there is no workspace.

```bash
# funding data and the resolution math (no keys needed)
cd packages/funding && npm ci
npm test
node src/cli.ts latest                     # current funding on all three venues
node src/cli.ts resolve --venue phoenix --asset SOL \
  --start 2026-12-07T06:00Z --end 2026-12-07T12:00Z --strike 0.1095   # re-derive a settled market (writes data/resolutions/)
node src/cli.ts hash ../keeper/data/resolutions/SOL-phoenix-gt10.95-20261207T0600Z-6h.samples.json
```

```bash
# web app (reads real devnet markets; works without any secret, the sponsor is just disabled)
cd apps/web && npm ci
cp .env.example .env.local                 # optional: RPC_URL (devnet), SPONSOR_SECRET_KEY (devnet sponsor)
npm test                                   # hash compatibility with packages/funding and the keeper artifacts
npm run dev                                # http://localhost:3000
```

```bash
# keeper (needs a devnet keypair at $SOLDING_KEY_DIR/devnet-keeper.json; never commit it)
cd packages/pmamm && npm ci                # the keeper loads @pm-amm/sdk and web3.js from here
cd ../funding && npm ci
cd ../keeper && npm ci
npx tsx src/cli.ts plan                    # dry run: what a tick would create / resolve / recycle / redeem
npx tsx src/cli.ts tick                    # one real pass
npx tsx src/cli.ts status                  # registry + on-chain status
```

Environment variables are documented in [`apps/web/.env.example`](apps/web/.env.example) and
[docs/WEB_INTEGRATION.md](docs/WEB_INTEGRATION.md). The app refuses mainnet RPC URLs.

## Limitations and trust model

- **Devnet and play money only.** mUSDC has no value; there is no deposit, withdrawal or real-money betting, and no
  mainnet version is promised. Phoenix data is real (mainnet, read-only); the markets are not.
- **The keeper is trusted to post results.** It creates every market, so on the pm-AMM it is the only wallet allowed
  to resolve them, and the pm-AMM has no oracle or dispute window. What you don't have to trust is the result: the
  rule was published first, the memo commits to the TWAP and a sha256 of the exact inputs, and anyone can recompute
  both from Phoenix's public API.
- **Phoenix only for settlement.** Pacifica and Hyperliquid are supported by `packages/funding` and shown as
  references in the app; no market settles on them.
- **Faucet limits.** Spark's mUSDC faucet has per-wallet, per-IP and global daily caps, and the global cap is often
  hit. When it refuses, `/api/sponsor` sends a smaller fallback ($100 of mUSDC, once per wallet per 24 h). Spark's
  SOL drip was empty during the build, so Solding sponsors 0.01 SOL per new practice account.
- **Scheduling.** GitHub's scheduled runs can be delayed or skipped, so the workflow has a second cron at :37 and a
  backup dispatcher triggers it via `workflow_dispatch`. Ticks are idempotent and resolution has no deadline, so a
  late run only delays settlement.
- **Thin liquidity.** Each market starts with 300 mUSDC; larger trades move the price noticeably.
- In-memory caches and rate limits in the web app are per Vercel instance (no shared store).

## What's next

From [docs/ROADMAP.md](docs/ROADMAP.md):

- Markets on **Pacifica** funding (the adapter and comparison data already exist).
- A **5% APR** strike, planned in the roadmap next to 10% and 10.95%.
- More testers and their feedback ([tester kit](docs/TESTERS.md)).

## Built with

- [Spark's pm-AMM](https://predict-pm-amm.dev) (`@pm-amm/sdk`, devnet program and mUSDC faucet). Spark's
  `pm-amm-helpers.ts` (sparkfun-labs/pm-amm, MIT) is copied verbatim with attribution in
  [`packages/pmamm/src/pm-amm-helpers.ts`](packages/pmamm/src/pm-amm-helpers.ts) and `apps/web/lib/pm-amm-helpers.ts`.
- [Phoenix](https://phoenix.trade) public perps API (funding history, market stats, trader state).
- Pacifica and Hyperliquid public APIs (comparison data).
- `@solana/web3.js`, `@solana/spl-token`, Solana wallet-adapter (+ Solana Mobile Wallet Adapter), SPL Memo.
- [Helius](https://helius.dev) devnet RPC (keeper on GitHub Actions and the web app's server-side RPC).
- Next.js, Tailwind CSS, Vercel, GitHub Actions.

## Author

Built solo by Niels ([@nielslecodeur](https://github.com/nielslecodeur)).

License: [MIT](LICENSE). Spark's copied helpers keep their own MIT notice.
