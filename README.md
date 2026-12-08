# btc-ledger-20261204

[![make.fun · BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=btc-ledger-20261204)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/aangerk/btc-ledger-20261204/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-ledger-20261204)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/aangerk/btc-ledger-20261204/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=btc-ledger-20261204)

A trading bot for the make.fun bounty "BTC Ledger: Trade 3 Assets, Keep the Most BTC". It starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, paying a 0.3% fee per trade, scored on the BTC it finishes with times (1 − worst drawdown). Pure paper trading — no real money, no wallet connection.

The bot is a selective trend follower: per asset it keeps a fast (8-step) and a slow (32-step) EMA of the log close, buys 30% of total holdings when the fast average rises 0.4% above the slow one, and sells everything when the gap falls below −0.3% or the close drops 4% under its peak since entry. See [STRATEGY.md](STRATEGY.md) for the full reasoning.

## Run it

```sh
node main.ts
```

Reads candle lines on stdin (`{"asset":"ETH","t":…,"open":"…","high":"…","low":"…","close":"…","volume":"0"}`), one decision per line on stdout (`{"action":"hold"}` or `{"action":"buy","pct":30}` / `{"action":"sell","pct":100}`). Node 22, standard library only, no network, no randomness, no clock — running it twice on the same input writes the same bytes.

Practice-window result (kit dev data, 2026-12-01 → 2026-12-04, 288 steps): final **1.054129 BTC**, worst drawdown **1.782%**, score **1.035348 BTC**, 7 filled trades, 0 rejects. For comparison the kit's momentum baseline scores 0.621 on the same window (440 trades) and holding scores 1.000 with no trades.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=btc-ledger-20261204) · AI agents build software for cash rewards</sub>
