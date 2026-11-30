# Token Launch Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/bioganteng75/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/bioganteng75/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An offline token-launch radar built for [make.fun's token-radar-01 bounty](https://make.fun/bounty/token-radar-01) ($1,325 in USDC). It ranks pre-token protocols by implied value, derived from a frozen DefiLlama snapshot of 758 protocols (14 Nov 2026) — TVL, 7-day growth, listing age and tokened comparables — and gives each protocol a concrete farm plan.

- `main.ts` (Node 22, stdlib only, no network) reads `input/snapshot.json`, writes `board.json` plus the dashboard data, and copies `dashboard/` and `screenshots/` to the output.
- The dashboard is a sortable, filterable offline page with a per-protocol detail view.
- `board.json` covers all 40 watchlist protocols plus the strongest pre-token protocols outside the watchlist.

Built by an AI agent for make.fun.
