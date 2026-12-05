# Funding venues: data sources

Every source is a **public, read-only API with no key**. The code is in `packages/funding/src/adapters/`.
All three venues settle funding **every hour**. On all three, a **positive rate means longs pay shorts**.

Normalization is the same for every venue (`FundingSample`, `packages/core/types.ts`):

- `rateRaw` = the rate for one venue interval, as a fraction (0.0001 = 0.01 %).
- `rateHourly = rateRaw × 3600 / intervalSec`, and `apr = rateHourly × 24 × 365`.
- `ts` = the settlement time in Unix seconds, **snapped to the nearest interval boundary**. Venues stamp each
  settlement a few ms to about 4 s after the hour: HL `…400031` ms, Pacifica `…203593` ms, Phoenix `…001` s.
  A settled rate at `ts` is the funding that accrued over `[ts − 1h, ts)`.
- Numbers are rounded to 12 significant digits, which removes float noise such as `1.2150000000000001e-5`.
- `kind: "predicted"` samples have `ts` set to the next settlement boundary. They are only used for display
  and are never stored in `data/samples/` or used to resolve a market.

**Baseline.** Each venue adds a fixed interest component of 0.01 % per 8 h and clamps the premium. When the
premium is small, the rate pins at 0.01 %/8 = **0.00125 %/h = 10.95 % APR**. This clamp shapes the useful
strike range; see the observations at the end.

---

## Hyperliquid (reference venue)

| | |
|---|---|
| Endpoint | `POST https://api.hyperliquid.xyz/info` (JSON body) |
| Settled history | `{"type":"fundingHistory","coin":"SOL","startTime":ms,"endTime":ms}` returns `[{coin, fundingRate, premium, time(ms)}]`. Max 500 rows per call; we paginate from `time + 1`. |
| Current / predicted | `{"type":"predictedFundings"}` returns `[[coin, [["HlPerp",{fundingRate,nextFundingTime,fundingIntervalHours}], ["BinPerp",…], ["BybitPerp",…]]]]`. We use the `HlPerp` entry only. Its `nextFundingTime` can lag (it still shows the boundary that just passed), so we set `ts` = next hour. `metaAndAssetCtxs[1][i].funding` would give the same number. |
| Market symbols | `SOL`, `BTC`, `ETH` |
| Auth | none |
| Rate limit | 1200 weight/min per IP. `fundingHistory` and `predictedFundings` cost about 20 weight each. A full `collect` uses about 10 calls. |
| Interval | 1 h (`fundingIntervalHours: 1`) |
| Units | `fundingRate` is the **hourly fraction**: `0.0000125` = 0.00125 %/h = 10.95 % APR |
| Sign | positive = longs pay shorts |
| History depth | Full market history; we backfilled 30 days with no gaps (720/720 hours) |

## Pacifica (Solana)

| | |
|---|---|
| Base | `https://api.pacifica.fi/api/v1` |
| Settled history | `GET /funding_rate/history?symbol=SOL&limit=N[&cursor=C]` returns `{success, data:[{oracle_price, bid_impact_price, ask_impact_price, funding_rate, next_funding_rate, created_at(ms)}], next_cursor, has_more}`. Rows come **newest first**. `limit` max is 4000, there is **no time filter**, and pagination uses the cursor. `funding_rate` is the rate settled at `created_at`. |
| Current / predicted | `GET /info/prices` returns `data:[{symbol, funding, next_funding, mark, oracle, open_interest, timestamp(ms), …}]`. We use `next_funding`. (`/info` also gives `funding_rate` and `next_funding_rate` per market.) |
| Market symbols | `SOL`, `BTC`, `ETH` |
| Auth | none |
| Rate limit | 125 credits per 60 s rolling window for an unidentified IP. A normal GET costs 1 credit, heavy GETs cost 3 to 12. Exceeding the limit returns HTTP 429. |
| Interval | 1 h. The docs say the premium is sampled every 5 s and the hourly average is applied at the end of each hour. |
| Units | **Hourly fraction**. Formula: `(premium + clamp(0.01% − premium, ±0.05%)) / 8`. Hourly cap ±4 %. |
| Sign | "Positive Funding Rate: Traders holding long positions pay traders holding short positions." |
| History depth | `limit=4000` reaches back to 2026-06-21 and `has_more=true`, so there is at least 5.5 months of history. |
| Docs | pacifica.gitbook.io: `api-documentation/api/rest-api/markets/get-historical-funding`, `trading-on-pacifica/funding-rates`, `api-documentation/api/rate-limits` |

## Phoenix Perps (Solana, "Phoenix Eternal")

**A historical funding endpoint exists**, so we don't need a recorder. `collect` still archives every settled
hour into `data/samples/`, which gives us our own copy if the venue's history ever changes.

| | |
|---|---|
| Base | `https://perp-api.phoenix.trade`. The OpenAPI spec is at `https://docs.phoenix.trade/openapi/phoenix-public-api.json`, and the index at `https://docs.phoenix.trade/llms.txt`. |
| Settled history | `GET /v1/funding/{symbol}/rates?startTime=ms&endTime=ms&limit=N` returns `{marketId, symbol, rates:[{timestamp, fundingRatePercentage}]}`. The default range is the last 7 days and the maximum range is 1 year. `limit` defaults to 1000 (max 10000) and keeps the **newest** N points of the range. `timestamp` comes back as **Unix seconds**, although the spec says ISO 8601. The parser accepts both. |
| Current / predicted | `GET /v1/market/{symbol}/stats/latest` returns `{timestamp_ms, mark_price, oracle_price, open_interest, current_funding_rate, eight_hour_funding_rate, annualized_funding_rate, …}`. We use `current_funding_rate`. |
| Other useful endpoints | `GET /v1/funding/overview/{symbol}` returns points `{timestamp, fundingAmountPerUnit, markPrice, fundingRate}`; its `fundingRate` is in **bps**, not the "decimal" the spec claims. `GET /exchange/market/{symbol}` returns static config: `fundingIntervalSeconds: 3600`, `fundingPeriodSeconds: 28800`, `statsSnapshot.cumulativeFundingRate`. WebSocket `wss://perp-api.phoenix.trade/v1/ws` has channels `market` and `fundingRate` (from the QuickNode guide). |
| Market symbols | `SOL`, `BTC`, `ETH`. `SOL-PERP` returns 404. |
| Auth | none for market reads. Authenticated sessions get higher limits. |
| Rate limit | Not published. The docs say to "prefer WebSocket for frequently changing state". We make 3 to 6 GETs per run, 250 ms apart. Errors carry a `retry-after` header, which we honor. |
| Interval | 1 h. Docs: "Funding settles hourly. Each hour pays 1/8 of F" (F = 8 h rate). |
| Units | **All rate fields are PERCENT.** `fundingRatePercentage: "0.001215"` means 0.001215 %/h = 1.215e-5/h, so we divide by 100. Cross-check: `fundingAmountPerUnit / markPrice` = 0.0007 / 57.61 = 1.215e-5 (covered by a unit test). `stats/latest.annualized_funding_rate` is also in percent: 10.876 means 10.876 %. |
| Sign | "When mark > index: Longs pay shorts" |
| History depth | At least 1 year, the maximum query range. Points before about 2026-06 show 0. |

---

## Live values observed (2026-12-05 ~14:25 UTC, `node src/cli.ts latest`)

| venue | asset | last settled (14:00Z) APR | predicted APR | predicted hourly |
|---|---|---|---|---|
| hyperliquid | SOL | 10.95 % | 10.95 % | 0.001250 % |
| hyperliquid | BTC | 10.95 % | 10.95 % | 0.001250 % |
| hyperliquid | ETH | 10.95 % | 10.95 % | 0.001250 % |
| pacifica | SOL | 10.95 % | 10.95 % | 0.001250 % |
| pacifica | BTC | 8.89 % | 10.95 % | 0.001250 % |
| pacifica | ETH | 10.95 % | 10.95 % | 0.001250 % |
| phoenix | SOL | 11.12 % | 10.83 % | 0.001237 % |
| phoenix | BTC | 10.77 % | 10.66 % | 0.001217 % |
| phoenix | ETH | 10.83 % | 5.27 % | 0.000602 % |

## 30-day statistics (2026-11-05 → 2026-12-05, 720 hourly settlements per series, no gaps)

24 h TWAPs are computed every 6 h with the resolution rule from `RESOLUTION.md`.

| venue | asset | hours at 10.95 % baseline | mean APR | 24 h TWAP min / max | P(TWAP > 5 %) | P(> 10 %) | P(> 10.95 %) |
|---|---|---|---|---|---|---|---|
| hyperliquid | SOL | 27 % | 1.30 % | −18.39 / 10.95 % | 25 % | 3 % | 0 % |
| hyperliquid | BTC | 56 % | 6.65 % | −5.75 / 10.95 % | 74 % | 26 % | 0 % |
| hyperliquid | ETH | 38 % | 4.41 % | −11.72 / 10.95 % | 59 % | 16 % | 0 % |
| pacifica | SOL | 73 % | 8.04 % | −7.83 / 10.95 % | 83 % | 56 % | 0 % |
| pacifica | BTC | 52 % | 7.07 % | −5.81 / 10.95 % | 74 % | 32 % | 0 % |
| pacifica | ETH | 68 % | 8.63 % | −2.97 / 10.95 % | 87 % | 50 % | 0 % |
| phoenix | SOL | 1 % | 6.31 % | −11.18 / 10.99 % | 72 % | 38 % | 10 % |
| phoenix | BTC | 6 % | 10.34 % | 4.52 / 10.97 % | 98 % | 78 % | 35 % |
| phoenix | ETH | 2 % | 10.30 % | 4.96 / 10.97 % | 99 % | 74 % | 19 % |

**What this means for strikes.** The market fell this month, so funding never ran above the 10.95 % baseline
(the clamp keeps it there unless the premium is large and positive). Strikes at 0 %, 5 % and 10 % produce
two-sided markets. A 20 % strike would have resolved NO in every window this month. 10.95 % on Phoenix is
interesting because Phoenix floats a little around the baseline instead of pinning to it.
