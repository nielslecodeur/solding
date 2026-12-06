# UX copy guide (shared by every web agent)

Positioning: **funding insurance for Phoenix perp traders.** The reader is someone who holds (or has held) a perp on
Phoenix. They know "long", "short", "APR", "SOL-PERP". Speak their language first, add a plain gloss second for the
newcomer. Speculation ("trade the view") is a secondary path, never the headline. UI language: English.

Hero line: "Funding moves. Your PnL shouldn't." Kicker: "Funding insurance for Phoenix perps".

## Vocabulary

| Concept | Say (primary) | Gloss (second, once per screen) |
|---|---|---|
| market | "SOL-PERP funding > 10.95% APR · 24h" (`tickerTitle`) with venue "Phoenix" next to it | "Will longs pay more than the 10.95% baseline?" (`plainShort`) |
| card header | "SOL-PERP · PHOENIX · 24H" (`tickerTag`) | — |
| funding | "funding" | "longs pay shorts every hour" |
| 10.95 % APR strike | "the Phoenix baseline (10.95% APR)" | "where Phoenix funding sits when the market is calm (its floor)". Never "normal". |
| 10 % strike | "10% APR, just under the baseline" | NO pays if funding dips below it |
| above strike | "runs hot" / "above the baseline" | — |
| below strike | "dips" / "below the baseline" | — |
| YES | "YES · hedges longs" (`SIDE_HEDGE.yes`) | pays $1/share if the average is above the strike |
| NO | "NO · hedges shorts & carry" (`SIDE_HEDGE.no`) | pays $1/share if it isn't |
| price | "40¢" / "40%" | "cost per $1 payout = the market's odds" |
| APR | "11.02% APR" (`apr()`, `strikeApr()`) | "annualized; positive = longs pay shorts" |
| TWAP | "24h average" | exact rule in Details |
| mUSDC | "$" | "play money (devnet)" once per screen |
| burner wallet | "practice account" | created in one click, no wallet needed |
| resolve | "settle" / "result" ("Settled NO — funding averaged 10.95% APR") | — |
| redeem | "collect" | — |
| pm-AMM | "markets on Spark's pm-AMM" (hero small print, footer, Details) | — |
| data source | "Phoenix public API" / "Phoenix data · live" | — |

## Verbs

- Primary paths (home hero, personas, /hedge, YES/NO tiles, buttons): **protect, hedge, lock, cover**. Not "bet".
- Speculation paths ("Or trade the view", /learn step 4, leaderboard): "trade the view", "take YES/NO"; "bet" is OK.
- Navigation: Markets · My funding (/hedge) · My positions (/portfolio) · Leaderboard · How it works · Proofs.

## Personas (always pair the side with who it protects)

- **You pay funding** (long) → protect with **YES**. Example: "$50,000 long at the baseline pays ~$15 a day. 25 YES at
  40¢ = $10. Funding runs hot → collect $25, enough to cover a day at ~29% APR."
- **You earn funding** (short / carry / basis) → protect with **NO**. Example: "$100,000 carry earns ~$30 a day. 27 NO
  at 15¢ on '> 10% APR · 24h' ≈ $4. Funding collapses → collect $27."
- Example prices are labeled as examples; live prices live on the market.

## Templates

- Ticker title: `SOL-PERP funding > 10.95% APR · 24h`
- Short subtitle (24h, baseline): "Will longs pay more than the 10.95% baseline?"
- Standalone question (share/OG): "Will SOL-PERP longs pay more than the 10.95% Phoenix baseline over these 24 hours?"
- Payout sentence: "25 YES at 40¢ = $10 → $25 if SOL-PERP funding averages above 10.95% APR. Otherwise you lose the $10."
- Times: local time for the user ("ends tomorrow 18:00 your time"), UTC in the tooltip.

Always keep the exact rule one click away (Details): TWAP of Phoenix settled hourly funding × 8,760, strictly greater
than the strike, under 80% coverage → NO. Never remove it.
