# Solding resolution rule (v1)

This is the public rule every Solding market is resolved by. It is fixed before any market is created. The
reference implementation is `packages/funding/src/twap.ts` (`computeResolution`). If this text and the code
ever disagree, **this text governs**, and the market is re-checked by hand.

## 1. What a market asks

> "Will the funding rate of **ASSET** on **VENUE**, time-weighted over **[windowStart, windowEnd)**, be
> **strictly greater than STRIKE % APR**?"

- **VENUE**: every listed Solding market uses **`phoenix`** (Phoenix Perps, a Solana venue, with about a year
  of public settled history). `pacifica` and `hyperliquid` are supported by the code and shown in the app as
  comparison only; no market is listed on them. **ASSET**: `SOL`, `BTC` or `ETH` (the venue's USD-margined perp).
- `windowStart` and `windowEnd` are whole UTC hours.
- **Trading closes when the window opens**: the pm-AMM market's `endTs` is **`windowStart`**, so nobody trades
  on a partly known average. The market is resolved after `windowEnd` (see §5, Timing). The program allows this
  because resolution has no deadline.
- Example id: `SOL-phoenix-gt10-20261206T1700Z-24h` means SOL on Phoenix, strike 10 % APR, window
  2026-12-06 17:00Z → 2026-12-07 17:00Z.

## 2. Source

Settled (realized) hourly funding rates are fetched from each venue's public history endpoint (details in `docs/VENUES.md`):

| venue | endpoint | field | unit conversion |
|---|---|---|---|
| phoenix | `GET https://perp-api.phoenix.trade/v1/funding/{ASSET}/rates?startTime&endTime` | `fundingRatePercentage` | percent → ÷ 100 |
| pacifica | `GET https://api.pacifica.fi/api/v1/funding_rate/history?symbol={ASSET}` | `funding_rate` | already a fraction |
| hyperliquid | `POST https://api.hyperliquid.xyz/info {"type":"fundingHistory","coin":ASSET,…}` | `fundingRate` | already a fraction |

All three venues settle every hour. On all three, positive means longs pay shorts. Predicted, indicative or
"current" rates never count, only settled ones.

## 3. Which samples count

1. Each settlement's timestamp is rounded to the **nearest whole hour**. Venues stamp settlements a few
   milliseconds to a few seconds after the hour.
2. A settlement counts if its rounded timestamp `t` satisfies **`windowStart ≤ t < windowEnd`**, which means
   the funding payments made during the window. A 24 h window has 24 such settlements, and a 6 h window has 6.
   A payment at `t` covers the funding accrued over the hour before `t`.
3. A timestamp that appears twice with the same value counts once. If it appears twice with different values,
   resolution stops and the data is checked by hand.

## 4. Formula

For each counted settlement `i`, `rateHourly_i = rate_i × 3600 / intervalSec_i`. Every venue here settles
hourly, so `rateHourly_i = rate_i`.

```
twapHourly = Σ (rateHourly_i × intervalSec_i) / Σ intervalSec_i     (= plain mean for hourly venues)
twapApr    = round6( twapHourly × 24 × 365 )
```

- Computed in IEEE-754 double precision, summing in ascending timestamp order. Each normalized value is first
  rounded to 12 significant digits.
- `round6` rounds half away from zero to 6 decimals of a fraction (0.000001 = 0.0001 percentage point of APR).
- **Outcome: YES if `twapApr > strikeApr`, otherwise NO.** A TWAP exactly equal to the strike resolves NO.
- Negative funding is allowed and counts as is. A strike of 0 % asks "did longs pay shorts on average?".

## 5. Missing data → INVALID → resolves NO

- `coverage = Σ intervalSec of counted settlements / (windowEnd − windowStart)`.
- If **coverage < 80 %**, or no settlement counts, the outcome is **INVALID**. For a 24 h window at least 20 of
  24 hours must be present, and for a 6 h window at least 5 of 6.
- Why 80 %: all three venues publish a complete, deterministic hourly history (30-day backfill: 720 of 720
  hours on all 9 series), so gaps only come from venue outages. Funding is strongly autocorrelated from hour
  to hour, so losing up to 1 hour in 5 moves the TWAP very little. Below that, the missing hours could decide
  the outcome, and selectively missing data would become a manipulation vector. The threshold is a single
  constant (`MIN_COVERAGE`), so 6 h and 24 h markets use the same rule.
- **Timing.** The resolver runs at least 5 minutes after `windowEnd`. It fetches the window **directly from
  the venue's history endpoint**, so a missed collector run never causes INVALID. If coverage is below 80 %,
  it retries every hour for up to 6 hours, then resolves with whatever is available (which may be INVALID).
  If the venue's history API is down for the whole 6 h, the resolver uses Solding's own archive
  (`packages/keeper/data/samples/<venue>-<asset>.jsonl`, the same normalized samples, archived by the keeper at
  every hourly run) and says so in the proof (`"source": "archive"`).
- **INVALID resolves NO on-chain.** The pm-AMM binary market has no void, refund or 50/50 outcome: it must
  resolve YES or NO. Since YES means "the TWAP was shown to be above the strike", a window that cannot be shown
  (coverage < 80 % after the retries above) resolves **NO**. The published artifact still says
  `"outcome": "INVALID"` next to `"onchainOutcome": "NO"`, so the case is visible.

## 6. Verifying a resolution

For each resolved market, the keeper publishes two files in `packages/keeper/data/resolutions/`:

- `<marketId>.samples.json`: the **exact bytes** that were hashed. This is a JSON array of the counted
  samples, sorted by `ts`, with object keys sorted alphabetically, no whitespace and no trailing newline.
  Numbers use JavaScript's shortest round-trip form.
- `<marketId>.json`: the spec, the resolution (`twapApr`, `sampleCount`, `outcome`, `samplesSha256`) and the coverage.

On-chain, the **same transaction** that calls `resolve_market` carries an SPL Memo instruction:

```
solding:v1:<specId>:<YES|NO>:<twapApr 6dp>:<samplesSha256>
e.g. solding:v1:SOL-phoenix-gt10.95-20261206T1700Z-24h:NO:0.109500:3f1c…(64 hex)
```

`<YES|NO>` is the on-chain outcome (INVALID shows as NO), `<twapApr 6dp>` is the TWAP APR as a fraction with 6
decimals (`0.109500` = 10.95 %), and `samplesSha256` is the sha256 of the samples file. The memo is the
commitment: once the transaction is final, the published files can be checked against it.

To verify a resolution:

0. Read the memo of the resolve transaction (`resolveTx` in `<marketId>.json`, on
   `https://solscan.io/tx/<resolveTx>?cluster=devnet`, or `getSignaturesForAddress(<market address>)`, which
   returns the memo).
1. `sha256sum <marketId>.samples.json` must equal the memo's `samplesSha256`. Equivalently, run
   `node src/cli.ts hash <file>` in `packages/funding`.
2. Recompute: the mean of the `rateHourly` fields × 8760, rounded to 6 decimals, must equal `twapApr`, and the
   comparison with the strike must give the outcome.
3. Check against the source: query the venue endpoint above for the window and compare each `rateRaw` (Phoenix:
   `fundingRatePercentage / 100`). For example:
   `curl "https://perp-api.phoenix.trade/v1/funding/SOL/rates?startTime=<windowStart·1000>&endTime=<windowEnd·1000>"`
4. Or rerun everything: in `packages/funding`, run
   `node src/cli.ts resolve --venue phoenix --asset SOL --start 2026-12-06T17:00Z --end 2026-12-07T17:00Z --strike 0.10`.
   This fetches from the venue and writes both files to `data/resolutions/`.

Each sample object has exactly these keys:
`apr, asset, intervalSec, kind, market, rateHourly, rateRaw, ts, venue`, with `kind = "settled"`.
