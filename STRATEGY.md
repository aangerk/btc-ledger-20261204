# STRATEGY.md — how the bot decides

## The game

The bot starts with 1 BTC of paper money and answers one 15-minute candle
line at a time (ETH, SOL, RAY, in that order, each quoted in BTC). Every
answer is `hold`, or `buy`/`sell` of a whole percent (20–100) of total
holdings E. A trade fills at the asset's **next** candle open with a 0.3%
fee, so every signal pays one step of lag plus 0.6% round-trip. Score is
`final BTC × (1 − worst drawdown)`, floored once at the end, and an entry
needs at least one filled trade to be prize-eligible. Nothing trades for
real.

## The idea in one line

Only ride a clear medium-term uptrend in an altcoin against BTC, in modest
size, and cut it fast when the trend breaks — because the score punishes
drawdown as hard as it rewards gains, and the fee punishes churn hardest of
all.

## Rules

Per asset, the bot keeps two exponential moving averages of the **log
close**: fast (span 8 steps = 2 hours) and slow (span 32 steps = 8 hours).
The log gap `fast − slow` is the trend signal.

- **Buy** 30% of total holdings when the gap rises above **+0.4%**, the
  asset is not held, no order for it is pending, and its post-sell cooldown
  (4 steps) has expired. Warmup: no trades until 32 closes have been seen,
  so the slow average means something.
- **Sell** 100% when the gap falls below **−0.3%**, or when the close drops
  **4%** below the highest close since entry (trailing stop). Either exit
  also starts the 4-step cooldown.
- **Otherwise hold.** In particular the bot never adds to a position and
  never trades on a single candle's direction.

## Why this shape

- **Hysteresis, not hair-trigger.** The kit's momentum baseline buys every
  up candle and sells every down candle: 440 trades on the practice window,
  final 0.788 BTC, score 0.621. Fees and fill lag eat it alive. A 0.4% /
  −0.3% band means the bot only moves when the trend is real; on practice it
  trades 7 times.
- **The stop protects the score, not just the balance.** Drawdown enters the
  score multiplicatively, so a 4% trailing stop caps how much any one ride
  can give back. A pure trend exit is too slow when a move reverses hard.
- **Size 30% per asset** caps total exposure at 90% with all three held, and
  leaves BTC in reserve so a buy is never rejected for insufficient balance
  (the bot also guards: total pending buys stay under 80% of tracked BTC).
- **The bot replays the ledger itself** (BigInt, exactly as the rules state
  it) to know E, positions and pending orders: a pending buy settles when the
  asset's next line arrives at its open; a line arriving later means the
  order was rejected for no candle. Sizing is exact except for other assets'
  fills earlier in the same step, which the bot only learns when their lines
  arrive — the 80% guard absorbs that lag.

## Tuning, and what was deliberately not done

Parameters were tuned on the practice window only (2026-12-01 → 2026-12-04):
a 324-run grid over spans, gaps and stops, then a second stage over size,
stop and cooldown. The chosen point (8 / 32 / +0.4% / −0.3% / 4% / 30% /
cooldown 4) sits on a **flat plateau** — neighbouring stops of 3–6% and
cooldowns of 0–8 all score within 0.005 — not a sharp peak, so it is not
knife-edge fitted to practice. Practice result: final 1.054129 BTC,
drawdown 1.782%, score 1.035348.

A never-sell variant scores **higher** on practice (1.048) and was rejected
on purpose: practice was a steady alt uptrend (ETH +9.5%, SOL +7.1%, RAY
+9.9% vs BTC), and a bot with no exit would ride a down move in the unseen
final window (2026-12-11 → 2026-12-14) with nothing to cut it. The exits
are insurance bought with ~1.3% of practice score.

## Determinism and limits

No network, no clock, no randomness. Prices are compared as BigInt; the
trend averages are plain floating-point EMAs, deterministic for the same
input on the same runtime. Two runs on the practice input produce
byte-identical answers (864 lines in, 864 out). Unparseable lines are
answered `hold` so the bot never breaks lockstep. It never writes to stderr
in normal operation.
