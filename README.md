# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/pisangcoklat28/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/pisangcoklat28/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**The Survey Ledger** — a token launch radar over a sealed DefiLlama snapshot of 758 protocols. It ranks 198 not-yet-token protocols by estimated launch value, with all 40 watchlist protocols (≥$50M TVL, no token) covered. The valuation model is fitted from the snapshot itself at runtime: a log-log OLS of market cap on TVL over the 128 protocols that already have priced tokens (intercept 3.0247, slope 0.5223), blended with a category peer-median multiple shrunk by peer count. Nothing is hand-set and no protocol name is hardcoded. Every row carries an uncertainty band, launch odds by category and age, its named peer set, a prose farm plan, and a verdict — **Work it / Watch it / Leave it**. Held-out leave-one-out error is 1.5813 ln units, reported honestly in the method panel.

The dashboard is a printed survey ledger — warm paper, ink masthead, serif type — with a sortable, filterable board, a per-protocol worksheet showing the full derivation of every number, a value-vs-TVL scatter with the fitted curve drawn over the live-token evidence, and a coverage ledger (758 = 128 priced / 288 token-unpriced / 198 ranked / 81 wrapper / 11 version / 52 exchange).

## Run it

```sh
node main.ts --input <snapshot.json>
```

Node 22+, standard library only, no network. The run is deterministic: two runs on the same snapshot produce byte-identical output (board, dashboard, screenshots and dossier) in `/output`.

## Layout

- `main.ts` — entrypoint: reads the sealed snapshot, fits the model, renders the dashboard, screenshots and dossier.
- `lib/model.ts` — the valuation model: runtime fit, peer blending, uncertainty bands, launch odds, farm plans.
- `dashboard/` — the generated survey-ledger dashboard (38,948 bytes of source).
- `screenshots/` — board, protocol detail, and filtered views.
- `vendor/makefun-board.ts` — the board helper mandated by the competition kit, vendored unchanged.

---
<sub>Entered on [make.fun](https://make.fun/?ref=pnkygqwg&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
