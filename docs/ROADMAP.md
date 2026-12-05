# Solding — Roadmap hackathon

Hackathon Solana « Perps & Prediction Markets » — https://hackathons.solana.com/hackathons/perps-and-prediction-markets
**Clôture : mardi 8 décembre 2026, 16 h ET = 22 h Paris.** Objectif interne : soumis à 18 h Paris.
Prix : main track 50 k$ sur 6 places (9,9 k → 7,1 k) + bounty Spark 1 k$ (« best use of the pm-AMM »).

## Le produit en une phrase

Des marchés de prédiction sur les taux de funding des perps Solana (Phoenix, Pacifica), échangés sur le pm-AMM de
Spark et résolus automatiquement à partir des données de funding publiées : les traders de carry couvrent leur
risque de funding, les spéculateurs jouent la direction du funding.

Exemple de marché : « Le funding SOL-PERP sur Phoenix, moyenné de samedi 18 h à dimanche 18 h, sera-t-il > 10 % APR ? »

## Positionnement (face aux concurrents)

- **Pendle Boros** (Arbitrum, > 20 Md$ de notionnel, 170+ marchés) prouve la demande pour trader le funding, mais
  ne couvre aucune venue Solana et vend des swaps de taux complexes.
- Solding = marchés **binaires simples**, sur **les venues Solana**, sur un AMM qui donne de la liquidité dès la
  création, avec une **résolution vérifiable** (le pm-AMM n'a pas d'oracle : on le fournit).
- RateX / Exponent : rendement à échéance (JitoSOL, JLP), pas le funding des perps.
- Dashboards de funding (Octav, perp-cli, Sharpe…) : ils affichent le taux, ils ne permettent pas de le trader.

## Architecture (cible MVP)

```
sources de funding        keeper (TS, Node)                      Solana devnet
Phoenix API  ─┐       ┌─ collector : relevés horaires, APR ─┐
Pacifica API ─┼──────►│  factory  : crée les marchés pm-AMM ├──► pm-AMM (GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y)
Hyperliquid ──┘       └─ resolver : TWAP → resolve + memo  ─┘     + tx memo = sha256(relevés)
                                │
                                ▼
                      web (Next.js, Vercel) : marchés, courbe funding vs seuil,
                      trade (burner wallet + Solflare), calculateur de couverture, page preuves
```

- Hyperliquid sert de référence/repli (API publique, sans clé) ; Phoenix et Pacifica sont les venues Solana.
- Résolution : moyenne (TWAP) des taux horaires relevés sur la fenêtre, annualisée ; règle écrite dans
  `docs/RESOLUTION.md` avant la création du premier marché. Le keeper est le créateur du marché, donc le seul
  autorisé à résoudre : la transparence vient des relevés publiés + hash on-chain.
- Tout en mUSDC devnet (argent fictif) : pas de pari en argent réel (ANJ en France).

## Planning (heure de Paris)

### Samedi 5 — lever les risques (gate G1 ce soir)
- [x] ~~Écrire à @mathis_btc~~ (payant, abandonné). Hypothèse : devnet suffit pour le main track ; pour Spark, on
      vise la note « intégration / ça marche aujourd'hui » plutôt que la traction mainnet.
- [ ] Vérifier dans Colosseum Copilot qu'aucune soumission « funding rate markets » n'existe déjà.
- [ ] Quickstart pm-AMM devnet avec `@pm-amm/sdk` : faucet mUSDC → créer un marché → acheter YES/NO → résoudre.
- [ ] Adapters funding : Hyperliquid (référence), Pacifica, Phoenix → format commun `{venue, market, ts, rateHourly, apr}`.
- [ ] Rédiger `docs/RESOLUTION.md` (source, fenêtre, TWAP, arrondi, cas « donnée manquante »).
- **G1 :** si un marché n'a pas été créé + tradé + résolu sur devnet ce soir → repli : pm-AMM gardé en
  périmètre minimal, on renforce le dashboard + calculateur, et on décide dimanche midi.

### Dimanche 6 — keeper + premiers vrais marchés
- [ ] Collector qui tourne (cron horaire), stockage JSON/SQLite des relevés.
- [ ] Factory : échelle de seuils × fenêtres (6 h, 24 h) pour SOL, BTC, ETH. Les données (30 j) montrent un funding
      collé au plancher 10,95 % APR (0,00125 %/h) sauf gros premium : seuils retenus **5 %, 10 %, 10,95 %**
      (« le funding va-t-il quitter le plancher ? »). 20 % abandonné (NO dans 100 % des fenêtres du mois).
- [ ] **Créer les premiers marchés dimanche matin** pour qu'ils soient résolus avant la démo.
- [ ] Resolver : après `endTs`, calcule le TWAP, résout, publie le memo avec le hash des relevés.
- [ ] Hébergement du keeper : Vercel Cron (clé devnet en variable d'env) ou process local.

### Lundi 7 — front + utilisateurs
- [ ] Next.js : liste des marchés, courbe funding en direct vs seuil, probas implicites.
- [ ] Trade : burner wallet (kit Spark, 1 000 mUSDC + 0,02 SOL) + Solflare.
- [ ] Calculateur « couvrir mon carry » : notional + venue → quels contrats acheter.
- [ ] Page preuves : relevés, TWAP, tx de résolution, hash.
- [ ] Déployer sur Vercel ; recruter 10–30 testeurs (amis, Discord, X) pour de vrais trades.
- [ ] **Gel des fonctionnalités lundi 23 h.**

### Mardi 8 — soumission
- [ ] README final : problème, démo, pourquoi Solana, pourquoi pm-AMM, ce qui préexistait (bot de carry), crédits Helius/OrbitFlare.
- [ ] Vidéo pitch < 3 min (pitch de startup) + walkthrough technique < 5 min.
- [ ] Brouillon soumis le matin, version finale **avant 18 h**.

## Ordre de coupe si retard
1. Phoenix (si l'API perps n'est pas accessible) → Pacifica + Hyperliquid seulement.
2. Hash on-chain par memo → relevés JSON publiés seulement.
3. Fenêtre 6 h → 24 h seulement.
4. Calculateur de couverture → texte explicatif.

## Questions ouvertes
- Traction devnet acceptée pour Spark ?
- API perps Phoenix publique (QuickNode documente un flux marché avec funding horaire) ?
- Intervalle de funding exact par venue (Phoenix horaire ; Pacifica à vérifier).
