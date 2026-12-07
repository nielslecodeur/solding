# Tester kit

Everything needed to recruit testers for Solding, run a 3-minute test and collect feedback.
Live site: https://solding.vercel.app

Ground rules for every message (EN and FR):

- It is a **demo on Solana devnet with play money (mUSDC)**. Nothing real at stake, nothing to deposit, nothing to win.
- Say "protect", "hedge", "take YES/NO", "position". Do not say "bet", "win money", "earn", and in French never
  "parier", "pari", "gagner de l'argent" (ANJ rules: this is not a real-money game).
- No invented numbers, no rewards, no airdrop, no "mainnet soon".
- Replace `<FORM_LINK>` with the Google Forms / Tally link before posting.

---

## 1. Invite messages

### X / Twitter (each fits in 280 characters; X counts a link as 23)

**EN, variant A (perp traders)**

> Do you pay funding on Phoenix perps? I built Solding: YES/NO markets on SOL/BTC/ETH-PERP funding, a hedge for the next 6h or 24h. Play money on Solana devnet, no wallet needed, takes 3 minutes. Looking for testers and honest feedback: https://solding.vercel.app

**EN, variant B (builder angle)**

> Solo hackathon build: funding insurance for Phoenix perp traders. Longs protect with YES, carry protects with NO, settled from Phoenix hourly funding with public proofs. Devnet, play money, no wallet needed, 3 minutes. Try it and tell me what breaks: https://solding.vercel.app

**FR, variante A (traders de perps)**

> Vous payez du funding sur les perps Phoenix ? J'ai construit Solding : des marchés YES/NO sur le funding SOL/BTC/ETH-PERP pour se couvrir sur 6h ou 24h. Argent fictif sur le devnet Solana, sans wallet, 3 minutes. Je cherche des testeurs : https://solding.vercel.app

**FR, variante B (projet)**

> Projet solo de hackathon : une assurance funding pour les traders de perps Phoenix. Long → YES, carry → NO, réglé à partir du funding horaire de Phoenix avec preuves publiques. Devnet, argent fictif, sans wallet, 3 min. Vos retours : https://solding.vercel.app

### Discord / Telegram community post

**EN**

> **Do you pay funding on Phoenix?**
>
> Long SOL-PERP: a funding spike eats your PnL, even when price goes your way. Short or carry: a funding drop kills
> your yield. I'm building **Solding** for the Solana Foundation Perps & Prediction Markets hackathon: YES/NO
> markets on whether SOL/BTC/ETH-PERP funding on Phoenix averages above a strike (10% or the 10.95% APR baseline)
> over the next 6h or 24h. **YES hedges longs, NO hedges shorts & carry.** Settlement uses Phoenix's published hourly
> funding, and every result has a public proof.
>
> It's a devnet demo: play money, no wallet needed, takes 3 minutes. You can also paste a Phoenix wallet (read-only,
> nothing to sign) to see what funding costs that position.
>
> Try it: https://solding.vercel.app
> 3-minute feedback form: <FORM_LINK>
> (Mods: happy to remove this if it's the wrong channel.)

**FR**

> **Vous payez du funding sur Phoenix ?**
>
> Long SOL-PERP : un pic de funding mange votre PnL, même quand le prix va dans votre sens. Short ou carry : une
> baisse du funding fait fondre votre rendement. Je construis **Solding** pour le hackathon Perps & Prediction
> Markets de la Solana Foundation : des marchés YES/NO sur la question « le funding SOL/BTC/ETH-PERP sur Phoenix
> sera-t-il en moyenne au-dessus d'un seuil (10 % ou la base Phoenix de 10,95 % APR) sur les prochaines 6h ou 24h ? ».
> **YES couvre les longs, NO couvre les shorts et le carry.** Le règlement utilise le funding horaire publié par
> Phoenix, et chaque résultat a une preuve publique.
>
> C'est une démo sur devnet : argent fictif, sans wallet, 3 minutes. Vous pouvez aussi coller une adresse de wallet
> Phoenix (lecture seule, rien à signer) pour voir ce que le funding coûte à cette position.
>
> Le site : https://solding.vercel.app
> Formulaire de retour (3 min) : <FORM_LINK>
> (Modos : je retire le message si ce n'est pas le bon salon.)

### DM to a friend who has never traded perps

**EN**

> Hey, can you give me 3 minutes? I built a site for a hackathon and I need fresh eyes. Perp traders pay or earn an
> hourly fee called "funding", and my site lets them hedge it with simple YES/NO questions. You don't need to
> understand any of that: it's play money on a Solana test network (devnet), no wallet, no sign-up.
> Open https://solding.vercel.app, click "Play with $1,000", follow the 5 steps below, then tell me where you got
> lost: <FORM_LINK>. Brutal honesty welcome.

**FR**

> Salut, tu peux me donner 3 minutes ? J'ai fait un site pour un hackathon et j'ai besoin d'un regard neuf. Les
> traders de perps paient ou touchent chaque heure des frais appelés « funding », et mon site leur permet de s'en
> couvrir avec des questions YES/NO. Pas besoin de comprendre tout ça : c'est de l'argent fictif sur un réseau de
> test Solana (devnet), sans wallet ni inscription.
> Va sur https://solding.vercel.app, clique sur « Play with $1,000 », suis les 5 étapes ci-dessous, puis dis-moi où
> tu as bloqué : <FORM_LINK>. Sois franc, ça m'aide vraiment.

---

## 2. The 3-minute mission

Paste this after the invite (the site is in English; the steps quote its buttons).

**Before you click anything:** look at the home page for 10 seconds and decide what you think the site does.
Remember the answer, the form asks for it.

1. **Practice account.** Click **Play with $1,000** (top right). A practice account is created in this browser with
   $1,000 of play money (devnet). No wallet, nothing to install.
   *Notice:* how long it took, and whether you understood it was play money.
2. **Read a market.** On the home page, scroll to the open markets and open one, e.g.
   "SOL-PERP funding > 10.95% APR · 24h".
   *Notice:* can you say in one sentence what YES pays, what NO pays, and what "39%" means?
3. **Take YES or NO.** Pick a side, enter a small amount ($20 to $50) and click **Buy YES / Buy NO**.
   *Notice:* did you know which side protects a long and which protects a short before buying? Any error or wait?
4. **My positions.** Open **My positions** in the menu.
   *Notice:* do you see your position and what it's worth now? Trading closes when the market's window opens, and
   the result is settled about 5 minutes after the window ends (6h or 24h later), so you can come back to collect.
5. **My funding.** Open **My funding**, then click **Try with a real Phoenix trader** (or paste your own Phoenix
   wallet: read-only on Phoenix mainnet, nothing to sign).
   *Notice:* do the funding cost and the suggested hedge make sense? Would a Phoenix trader act on it?

Optional: open **Proofs** and check whether you would trust how a market was settled.

---

## 3. Feedback form

Paste into Google Forms or Tally. 8 questions, about 3 minutes. Questions 1 to 7 are required, 8 is optional.

1. **In 10 seconds on the home page, what did you think Solding does?** (short answer)
2. **Do you trade perps?** (single choice)
   - No, never
   - Yes, but not on Phoenix
   - Yes, on Phoenix
3. **Which steps did you complete?** (checkboxes)
   - 1 Practice account
   - 2 Read a market
   - 3 Took YES or NO
   - 4 Checked My positions
   - 5 Checked My funding
4. **Where did you get stuck, confused or hesitate?** (paragraph; "nowhere" is a valid answer)
5. **In your own words: who should take YES, and who should take NO?** (short answer)
6. **If you trade perps on Phoenix: would a funding hedge like this be useful to you?** (single choice + why)
   - Yes, I'd use it
   - Maybe, if... (explain)
   - No (explain)
   - I don't trade perps
7. **From 0 to 10, how likely are you to recommend Solding to a friend who trades perps?** (linear scale 0-10)
8. **One thing you would change first?** (short answer, optional) — plus an optional field: "Your practice account
   address (shown under the balance, top right), if you want your trades matched to your feedback."

### Metrics to report in the submission

Report only measured numbers, with the date and time you read them. All of them are on **/stats**
(https://solding.vercel.app/stats), recounted every minute from Solana devnet; each tile links to where it can be
checked. Wait until the "Still counting some recent trades…" note is gone (numbers marked ≥ are lower bounds) before copying a number.

| Metric | Where to read it |
|---|---|
| **Traders** | "Traders" tile on /stats: wallets with at least one trade, keeper and sponsor excluded. Same as the row count on /leaderboard. Report form responses separately. |
| **Trades / volume** | "Trades" and "Volume traded" tiles on /stats (YES / NO buys and sells; collecting a payout is not a trade). Volume is play money (mUSDC). |
| **Markets** | "Markets created", "Markets settled" (YES / NO split, proofs matching their memo) and "Open now" on /stats. Settlements match the counter on **/proofs**. |
| **Practice accounts** | "Practice accounts funded" on /stats: unique wallets funded by our sponsor (memo `solding:sponsor:v1` / `solding:sponsor:musdc:v1`). |
| **Activity over time** | "Trades per day (UTC)" chart on /stats ("Show as table" for the exact numbers). |

Also worth one line if there is enough data: share of testers who could answer question 5 correctly, and the median
of question 7. Do not round up, extrapolate or quote testimonials without permission.

---

## 4. What to say if asked

**EN**

- **Is it real money?** No. Everything runs on Solana devnet with mUSDC, a test token with no value. You can't deposit
  or withdraw real funds, and there is nothing to buy. The practice account lives in your browser.
- **Why devnet?** It's a hackathon demo: the goal is to test whether funding insurance is understood and useful before
  anything else. The markets run on Spark's pm-AMM on devnet. There is no mainnet version, and none is promised.
- **Who settles the markets?** A keeper, a script run by me (the builder), creates the markets and settles each one
  about 5 minutes after its window ends. The pm-AMM has no oracle, so you do have to trust the keeper to post the
  result, but you don't have to trust the result: the rule was published before the first market, each settlement
  transaction carries the TWAP and a sha256 of the Phoenix samples used, and the Proofs page recomputes them from
  Phoenix's public API so anyone can check.
- **What is funding?** On a perp (a future with no expiry), the crowded side pays the other every hour to keep the
  price close to spot. On Phoenix that's usually longs paying shorts. It's quoted as an APR (hourly rate × 8,760);
  when the market is calm, Phoenix funding sits at its 10.95% APR baseline.
- **What does YES / NO pay?** $1 of play money per share. YES pays if the average funding over the window is strictly
  above the strike, NO pays otherwise (and NO if Phoenix published under 80% of the hours).
- **Do I have to connect my Phoenix wallet?** No. My funding can read a pasted address, read-only, nothing to sign.

**FR**

- **C'est de l'argent réel ?** Non. Tout tourne sur le devnet Solana avec du mUSDC, un jeton de test sans valeur. On
  ne peut ni déposer ni retirer de vrais fonds, et il n'y a rien à acheter. Le compte d'entraînement est stocké dans
  votre navigateur.
- **Pourquoi le devnet ?** C'est une démo de hackathon : l'objectif est de vérifier que l'assurance funding est
  comprise et utile avant toute autre chose. Les marchés tournent sur le pm-AMM de Spark, sur devnet. Il n'y a pas de
  version mainnet et aucune n'est annoncée.
- **Qui règle les marchés ?** Un keeper, un script que je fais tourner moi-même, crée les marchés et règle chacun
  environ 5 minutes après la fin de sa fenêtre. Le pm-AMM n'a pas d'oracle : il faut donc faire confiance au keeper
  pour publier le résultat, mais pas au résultat lui-même. La règle a été publiée avant le premier marché, chaque
  transaction de règlement contient la TWAP et un sha256 des données Phoenix utilisées, et la page Proofs les recalcule
  depuis l'API publique de Phoenix : tout le monde peut vérifier.
- **C'est quoi le funding ?** Sur un perp (un contrat à terme sans échéance), le côté le plus chargé paie l'autre
  chaque heure pour garder le prix proche du spot. Sur Phoenix, ce sont en général les longs qui paient les shorts.
  Il s'exprime en APR (taux horaire × 8 760) ; quand le marché est calme, il reste à la base Phoenix de 10,95 % APR.
- **Que rapportent YES / NO ?** 1 $ d'argent fictif par part. YES paie si le funding moyen sur la fenêtre est
  strictement au-dessus du seuil, NO paie sinon (et NO aussi si Phoenix a publié moins de 80 % des heures).
- **Faut-il connecter mon wallet Phoenix ?** Non. My funding peut lire une adresse collée, en lecture seule, sans
  rien signer.
