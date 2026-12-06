# UX copy guide (shared by every web agent)

Goal: someone who has never traded a perp understands a market in 5 seconds. UI language: English.
Technical terms are allowed only in a collapsed "Details" block, on /proofs and in tooltips.

| Technical | Say instead |
|---|---|
| funding rate | "funding" first time with a gloss: "the fee longs pay shorts every hour" |
| 10.95 % APR strike | "the normal level" (Phoenix's floor: funding sits there when the market is calm) |
| 10 % strike | "just below normal" (YES = funding doesn't drop below normal) |
| above strike | "above normal" / "runs hot" |
| TWAP | "average" ("averaged over the 24 hours") |
| APR | "%/yr" in small print; prefer words (calm / normal / hot) in headlines |
| mUSDC | "$" with the note "play money (devnet)" once per screen |
| burner wallet | "practice account" — created in one click, no wallet needed |
| devnet / SOL fees | hidden; one line in Details: "runs on Solana devnet, nothing real at stake" |
| resolve | "result" ("Result: YES — funding averaged 11.02 %") |
| redeem | "collect winnings" |
| pm-AMM | only in Details/footer: "priced by Spark's pm-AMM" |

Plain question template (24h):  "Will SOL traders pay more than the normal funding over the next 24 hours?"
Plain question template (6h):   "Will SOL funding run hot between 18:00 and 00:00 UTC?"
Always show the exact rule one click away (Details), never remove it.

YES/NO payout sentence: "Bet $50 on YES → get $112 if funding averages above 10.95 %/yr. Otherwise you lose $50."
Times: show local time to the user ("ends tomorrow 18:00 your time") with UTC in the tooltip.
