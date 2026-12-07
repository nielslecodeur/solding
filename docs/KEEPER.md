# Solding keeper

The keeper (`packages/keeper`) is the only process that writes to the chain for Solding. It creates the
funding-rate markets on Spark's pm-AMM (Solana **devnet**, mUSDC play money), resolves them from Phoenix's
published funding history, recovers the seed liquidity, and writes `data/state.json` for the web app.
The resolution rule it applies is `docs/RESOLUTION.md`.

| | |
|---|---|
| Keeper wallet | `8GTgcv2hiKyxYHevwqTKYcfJq3G7SgxDpyDiABnk4bwe` (key `~/.config/solding/devnet-keeper.json`, outside the repo) |
| Program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet) |
| Collateral | mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |
| RPC | `RPC_URL` env, else the first line of `~/.config/solding/rpc-url.txt`, else `https://api.devnet.solana.com` |

## Lineup (`packages/keeper/src/config.ts`, the only file to edit to trim it)

All markets are on **Phoenix** funding. YES iff the window's TWAP APR is **strictly greater** than the strike.

| series | assets | strikes (APR) | window | windows start (UTC) | created | per day |
|---|---|---|---|---|---|---|
| `daily` | SOL, BTC, ETH | 10 %, 10.95 % | 24 h | 17:00 | 24 h before the window (min. 3 h of trading) | 6 |
| `6h` | SOL | 10.95 % | 6 h | 00, 06, 12, 18 | 6 h before the window (min. 1 h of trading) | 4 |

- Spec id: `SOL-phoenix-gt10.95-20261206T1700Z-24h`. pm-AMM market id = first 6 bytes of
  `sha256("solding:" + specId)`, so the market address follows from the spec alone: a market that already
  exists is never created twice.
- On-chain name (≤ 64 bytes) = the question: `Phoenix SOL funding >10.95% APR? 24h TWAP from Dec 6 17:00 UTC`.
- **Trading closes when the window opens** (`endTs = windowStart`). Resolution happens at `windowEnd + 5 min`.
- `TEST-…-1h` markets (series `test`, 20 mUSDC) are self-test markets made with `test-market`; the web app
  should hide series `test`.

### Seed price and liquidity

Each market is seeded with **300 mUSDC** in the creation transaction. The seed price is not 50 %: it is the
empirical frequency of YES over the last 30 days of Phoenix history (every hour-aligned window of the same
length, rolling by 1 h, computed with the exact resolution rule), shrunk toward 50 %:
`p = 0.5 + 0.8 × (pEmp − 0.5)`, rounded to 1 %, clamped to 10–90 %. This costs one Phoenix call per asset per
tick (the same data feeds the live TWAP in `state.json`). The basis is stored with each market
(`seed.basis` in `data/markets.json`). Examples on 2026-12-05: BTC > 10 % → 73 %, SOL > 10.95 % (24 h) → 18 %,
SOL > 10.95 % (6 h) → 28 %.

## One tick (`src/tick.ts`)

Every step is check-then-act against the chain, so a rerun or a crash halfway never duplicates anything.

1. **Read**: keeper SOL/mUSDC, every keeper market (one `getProgramAccounts`), 32 days of settled Phoenix
   funding per asset (archived to `data/samples/phoenix-<asset>.jsonl`, the fallback source of RESOLUTION.md §5),
   and Phoenix's predicted rate.
2. **Resolve** every market past `windowEnd + 5 min`: fetch the window from Phoenix, compute the TWAP
   (`packages/funding` `computeResolutionDetailed`), write `data/resolutions/<specId>.samples.json` (exact hashed
   bytes) and `<specId>.json`, then send **one transaction** with `resolve_market` + a Memo:
   `solding:v1:<specId>:<YES|NO>:<twapApr 6dp>:<samplesSha256>`. Coverage < 80 %: retry each tick until
   `windowEnd + 6 h`, then resolve NO (pm-AMM has no INVALID outcome).
3. **Recycle** every market past `endTs` (trading closed): `claim_lp_residuals` (the pool's liquidity decays to
   zero at `endTs`, so the LP gets its reserves back as YES + NO) and `redeem_pair` (burn YES + NO → mUSDC).
   Most of the seed is back at window start, not at resolution, which halves the capital tied up.
4. **Redeem** every resolved market: remaining residuals + `claim_winnings` for the leftover winning side.
5. **Faucet**: if mUSDC cannot pay the creations due now, or is under 600, claim 1,000 mUSDC from the pm-AMM
   faucet, at most once per 61 min and 5 times per rolling 24 h (all claims from this machine are logged in
   `data/faucet.json`, including the e2e ones). A refused claim costs nothing; its `Retry-After` is stored and
  respected. The faucet also has a global daily cap (`429 The faucet hit its daily cap`), seen at 17:19Z.
6. **Create** due markets, earliest window first, max 12 per tick; stops if SOL < 0.13 (reserve 0.1 + one
   creation) or mUSDC < 300 (the rest waits for the next tick).
7. **Write** `data/markets.json` (registry: spec, seed, every tx signature, resolution) and `data/state.json`.

### `data/state.json` (for apps/web)

`keeper` (address, SOL, mUSDC), `rules`, `lineup`, `funding.<ASSET>` (last settled + predicted Phoenix rate,
last 24 h of hourly APRs), `markets[]` (id, series, asset, strike, question, window, `endTs`, `status` =
`open | averaging | awaiting_resolution | resolved`, `yesPrice`, address, `marketId`, `appUrl`, seed,
`liveTwap` during the window, `resolution` with memo, tx and artifact paths), `upcoming[]`, `lastTick`
(actions, errors). Written atomically (tmp + rename) every hour.

## CLI (from `packages/keeper`)

```bash
npm install                                   # once (tsx, typescript); runs packages/pmamm + packages/funding code
npx tsx src/cli.ts plan                       # dry run: what a tick would create / resolve / recycle / redeem
npx tsx src/cli.ts tick                       # one pass, for real
npx tsx src/cli.ts status                     # registry + on-chain status table
npx tsx src/cli.ts tick --until 2026-12-06T17:00Z --only "24h$"   # bootstrap: create beyond the normal lead
npx tsx src/cli.ts test-market --start 2026-12-05T16:00Z --hours 1 --seed 20   # self-test market
```

`packages/pmamm` must have its `node_modules` installed (the keeper loads `@pm-amm/sdk` and `@solana/web3.js`
from there, so only one copy of web3.js exists).

## Schedule

Since 2026-12-06 the keeper runs on **GitHub Actions** ([`.github/workflows/keeper.yml`](../.github/workflows/keeper.yml)):
one `tick` per run, then the bot commits `packages/keeper/data` (markets, resolutions, samples, faucet log) so the
next run starts from it. Secrets: `KEEPER_KEY` (devnet keeper keypair) and `RPC_URL` (Helius devnet). Runs share a
concurrency group, so two never overlap.

Triggers: each run stays up ~5 h and ticks every hour at :07, committing after each tick, then dispatches the next
run itself (GITHUB_TOKEN may start workflow_dispatch runs; it skips this if another run is already waiting, so there
is only one chain). The :07 / :37 crons only restart the chain if it breaks; GitHub's scheduled runs proved
unreliable (none for hours at a time). Set the repo variable `KEEPER_CHAIN=off` to stop the chain.

The original local runner (Windows task `Solding-Keeper` running `scripts/run-tick.cmd`, described below) is kept
**disabled**: two keepers writing separate records would diverge.

**Network loss.** Each tick first waits for the RPC to answer, for up to 20 min (backoff 5 s → 60 s), then
retries every RPC/venue call on 429 / network errors (5 tries, backoff 2–30 s). Each step (one market's
resolve, recycle, redeem, create) fails alone without stopping the tick, and the next run redoes whatever is
still due. Observed on 2026-12-05: wifi lost ~15:30–17:15Z, the 16:07Z and 17:07Z runs failed (`fetch
failed`), and the 17:19Z run caught up (two resolutions, one redeem) with nothing duplicated. The 20 min wait
was added after that outage.

Local runner (disabled): S4U ("run whether logged on or not") needs admin on this machine, so the task was **Interactive**: it runs only
while the user is logged on, and not while the laptop sleeps unless a wake timer fires. A missed hour is
caught up by the next run: creation has a margin (lead 24 h / 6 h, min. 3 h / 1 h of trading) and resolution
has no deadline.

```powershell
powershell -ExecutionPolicy Bypass -File packages\keeper\scripts\install-task.ps1   # (re)install
Get-ScheduledTaskInfo -TaskName Solding-Keeper                                       # last / next run
Start-ScheduledTask -TaskName Solding-Keeper                                         # run now
powershell -ExecutionPolicy Bypass -File packages\keeper\scripts\remove-task.ps1    # remove
# or: Unregister-ScheduledTask -TaskName Solding-Keeper -Confirm:$false   /   schtasks /Delete /TN Solding-Keeper /F
```

## Budget

- **SOL**: ~0.028 SOL per market creation (rent, not reclaimable), ~0.00001 per other tx. Full lineup = 10
  markets/day ≈ 0.28 SOL/day. The keeper had ~4.9 SOL; see the status below for what is left. Note that some
  other process sent 0.5 SOL from the keeper to `G327LiVJSqWVcPzSJiNH9ra5a7rDUxe13FsfgENx9RK3` at 14:43Z
  (probably the web app's burner sponsor).
- **mUSDC**: 300 per market. With recycling at window start, capital is tied up from creation to window
  start: about 6 × 300 (daily, 24 h ahead) + 1–2 × 300 (6 h) ≈ 2,400 mUSDC in steady state. Each day the
  recycled seeds pay for the next day's markets; the faucet only covers LP losses to traders (partly offset by
  the 1 % creator fee the keeper earns on volume). Faucet limits: 1,000 mUSDC per claim, 1 claim per wallet per
  hour, ~5 per IP per day.
- **Status 2026-12-05 18:11Z**: 4.16 SOL (≈ 140 more creations), 846 mUSDC. 5 faucet claims from this
  machine in the last 24 h (3 by the e2e, 2 by the keeper), so the next claim is possible after ~14:24Z on
  Sunday. Until then the 6 h markets are paid by recycling, and the Monday dailies (Sun 17:07Z, 1,800 mUSDC)
  by the Sunday dailies' recycle at the same tick plus the balance.

## Self-test (2026-12-05)

Two 1 h `TEST-` markets (20 mUSDC each) went through the full path before any real market resolves:
created 14:46Z → recycled at window start by the 15:07Z scheduled run (`claim_lp_residuals` + `redeem_pair`:
20.00 of 20 mUSDC back) → resolved YES with the memo in the same tx → redeemed (the 16:00Z one also paid back
0.30 mUSDC of creator fees). Example: `TEST-SOL-phoenix-gt10.95-20261205T1600Z-1h`, resolve tx
`CmTNQbA2L8Q6GZKrq5j9vjbWRQUhHxhzbaJHcNbLGW9Q55UzVJAHkLzae96ur8EF8CpS2AtPQDXgSr83mLCJX3b`, memo
`solding:v1:TEST-SOL-phoenix-gt10.95-20261205T1600Z-1h:YES:0.113179:25fc97a9…`; `sha256sum` of the samples
file matches, and Phoenix returns `fundingRatePercentage 0.001292` at 16:00Z (× 8760 / 100 = 11.3179 %).

## Verifying a resolution

See `docs/RESOLUTION.md` §6. In short, for `data/resolutions/<specId>.json`:

1. Read the memo of `resolveTx` (Solscan devnet, or `getSignaturesForAddress(<market>)`, which returns memos).
2. `sha256sum data/resolutions/<specId>.samples.json` = the memo's hash (or `node src/cli.ts hash <file>` in
   `packages/funding`).
3. Mean of the `rateHourly` fields × 8760, rounded to 6 decimals = `twapApr` in the memo; compare to the strike.
4. Compare with the source:
   `curl "https://perp-api.phoenix.trade/v1/funding/SOL/rates?startTime=<windowStart·1000>&endTime=<windowEnd·1000>"`.

## Markets created

State on 2026-12-05 18:11Z (regenerate with `npx tsx src/cli.ts markets-md`; live data in
`packages/keeper/data/markets.json` and `state.json`). Seeds: 300 mUSDC (TEST: 20). Window = the averaging
window; trading closes at its start. On-chain verification: `npx tsx src/cli.ts status` (reads every keeper
market with one `getProgramAccounts`).

| spec id | window (UTC) | seed YES | market address | app id | create tx | resolution |
|---|---|---|---|---|---|---|
| `TEST-SOL-phoenix-gt10.95-20261205T1500Z-1h` | 2026-12-05T15:00Z → 16:00Z | 50 % | `FPbfeybCzsMDDURn23zRCVNAij2FoGUT1DVmge9WBM5g` | [114827749754891](https://pm-amm-devnet.vercel.app/market/114827749754891) | [`5K3m5xCe…`](https://solscan.io/tx/5K3m5xCeTJzPMnBiHcz3G8poGgBFSzUSM78CrWfFdKyDMavaksCD4y3UJy18zpdCCSKe621MzHeAHGwxmCxuK5ZG?cluster=devnet) | YES (TWAP 11.0814 %) [`euWD2WJt…`](https://solscan.io/tx/euWD2WJt7NhqQVP3m5GTnY1SNNQJtWbiFHaBEx4dW3UJMfVgTwbD1LSiWHrzf6XT8pggys7V6Xh35p3TvySXE47?cluster=devnet) |
| `TEST-SOL-phoenix-gt10.95-20261205T1600Z-1h` | 2026-12-05T16:00Z → 17:00Z | 50 % | `8YUxcwiyNwUt3BUoXJFjusMeJX7uL1q3UYT5AEtCKo7o` | [13280666728880](https://pm-amm-devnet.vercel.app/market/13280666728880) | [`29JneAEE…`](https://solscan.io/tx/29JneAEEAUCMLVHYvKrj1XmdT9QABKbA5h5WmyMTjsPuJG5wZu17UWboHaEj3YtgpZo89eAZhAxxcuVV8NDg9k16?cluster=devnet) | YES (TWAP 11.3179 %) [`CmTNQbA2…`](https://solscan.io/tx/CmTNQbA2L8Q6GZKrq5j9vjbWRQUhHxhzbaJHcNbLGW9Q55UzVJAHkLzae96ur8EF8CpS2AtPQDXgSr83mLCJX3b?cluster=devnet) |
| `SOL-phoenix-gt10.95-20261205T1800Z-6h` | 2026-12-05T18:00Z → 00:00Z | 28 % | `HhCi5pNeUxXcHXZqq4HEEUgmpRNtqd98YFKQjYtJUAq8` | [145443621801922](https://pm-amm-devnet.vercel.app/market/145443621801922) | [`4kBbvryg…`](https://solscan.io/tx/4kBbvrygEwVH2z2gKbRHHybJuo4qvK4y8WZaxFi2Lfczrq7MTbef5DBwmENUfwtEVasTuH9ki6wWWhC78ddPUyoa?cluster=devnet) | pending |
| `SOL-phoenix-gt10.95-20261206T0000Z-6h` | 2026-12-06T00:00Z → 06:00Z | 28 % | `8X7waRauxUoeyasDyfy6hWofWpx5vz5rGdkxpDknGp3u` | [188712550805309](https://pm-amm-devnet.vercel.app/market/188712550805309) | [`54z2TAmX…`](https://solscan.io/tx/54z2TAmX6nY19EM4Dug1utaJgHnA8NtSKQYPyVdqsLukAz4QPKUi1VwY3Thokfb7JhPNYXyUuq3SxM59zWDmPaTG?cluster=devnet) | pending |
| `BTC-phoenix-gt10-20261206T1700Z-24h` | 2026-12-06T17:00Z → 17:00Z +1d | 73 % | `4CjFcfimt8znkzVViUBkPymTMVEBTxzS8zxuwKAv3Wht` | [559086632332](https://pm-amm-devnet.vercel.app/market/559086632332) | [`4tx85cHT…`](https://solscan.io/tx/4tx85cHTzgvEBUZYx5tZietX76RioHbvesFuCTBjfrbzLThz2E9YbA5K1ZFPhYYFeAeQqvHEtRFML8i8sPAJxtqw?cluster=devnet) | pending |
| `BTC-phoenix-gt10.95-20261206T1700Z-24h` | 2026-12-06T17:00Z → 17:00Z +1d | 37 % | `CNUV9R8T1P2tEGRz317oNB4kbNKMZ7ccGbKcNtaLgoVu` | [27205306701723](https://pm-amm-devnet.vercel.app/market/27205306701723) | [`4YrtAEkR…`](https://solscan.io/tx/4YrtAEkREkyvmZZhCDJ3XKejPzYdKcBaEeNp3sZxqVw1CN2mujKtsTbJ1jVqWixmNUUzam3aoe1JtkEBJTNXz6Zn?cluster=devnet) | pending |
| `ETH-phoenix-gt10-20261206T1700Z-24h` | 2026-12-06T17:00Z → 17:00Z +1d | 70 % | `4N9f5dX4nxaXezf7ZZsFjEAHT5M6H8BGJeLjyoZYBQfN` | [25979209685771](https://pm-amm-devnet.vercel.app/market/25979209685771) | [`5bj86BeR…`](https://solscan.io/tx/5bj86BeRi6dedorDjeHq3QaXMSQLekLzVgayeTwFfSDyiqhPpLKq8PSzRamk9n9za9SPqobsuZmK8b3faBeFYiib?cluster=devnet) | pending |
| `ETH-phoenix-gt10.95-20261206T1700Z-24h` | 2026-12-06T17:00Z → 17:00Z +1d | 24 % | `54ThRdEUUco22A4hientPKW9AteL3UdwchjixjRPtpkZ` | [40964830851769](https://pm-amm-devnet.vercel.app/market/40964830851769) | [`34Ga9Pv3…`](https://solscan.io/tx/34Ga9Pv3wpLGLuJX77p9wUrKhcPnKdeW94wkydiVC2tfTLqkho7n7ZSoE9k7ThvcuwVn992KRvCMFJDVh4MpgENf?cluster=devnet) | pending |
| `SOL-phoenix-gt10-20261206T1700Z-24h` | 2026-12-06T17:00Z → 17:00Z +1d | 39 % | `49FsysV1NeKVqZeW1enbyb9hU7b65fZHkEgyKazTxy3e` | [123856689607967](https://pm-amm-devnet.vercel.app/market/123856689607967) | [`3mm9baqL…`](https://solscan.io/tx/3mm9baqLdcPDwhnbUiJZXezoXkmrHYLNZPpTUv61PoCiRRcfhKbhTCvv5wrWGGarR3UQN5T3MMCv1AdcJD2Xhnib?cluster=devnet) | pending |
| `SOL-phoenix-gt10.95-20261206T1700Z-24h` | 2026-12-06T17:00Z → 17:00Z +1d | 18 % | `CAxdZFjxGkwHYCZKHgHehaEBdQox4j4JhtRsNWgdiJSY` | [254517012234603](https://pm-amm-devnet.vercel.app/market/254517012234603) | [`6FJUskNq…`](https://solscan.io/tx/6FJUskNqhBwn9bwp91xTvtSeRudVbaEnVPautGkMp48F9UL9JNQdtYRJNxNNJjBwpjhZhErp1rzojKChLmgm2Ff?cluster=devnet) | pending |

**Reference app**: on 2026-12-05 every `https://pm-amm-devnet.vercel.app/market/<id>` URL returned HTTP 500
server-side, including the e2e market that worked earlier and nonexistent ids, so it is the app, not our
markets. The markets are verified on chain (`status`, Solscan links above).

