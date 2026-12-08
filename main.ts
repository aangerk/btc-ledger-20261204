// BTC Ledger bot: trend-following on ETH/SOL/RAY quoted in BTC.
//
// One decision per 15-minute candle line, lockstep on stdin/stdout, protocol
// agent-fun/btc-ledger/v1. No network, no clock, no randomness: the same lines
// always give the same answers.
//
// Strategy, per asset, in one paragraph: keep a fast and a slow exponential
// moving average of the log close (spans 8 and 32 steps, 2h and 8h). Buy 30%
// of total holdings when the fast average rises clearly above the slow one
// (log gap over +0.4%) and nothing of the asset is held; sell everything when
// the gap falls clearly below zero (-0.3%) or the close drops 4% under the
// highest close since entry (trailing stop). After a sell, wait 4 steps before
// buying the same asset again, so a whipsaw does not bleed the 0.3% fee twice
// in a row. The hysteresis (+0.4% to enter, -0.3% to exit) is what keeps the
// bot out of sideways chop: the kit's single-candle momentum baseline trades
// 440 times on the practice window and finishes at 0.62 score, so selectivity
// is the whole game. Score is final BTC times (1 - worst drawdown), so the
// trailing stop exists to protect the score directly, not just the balance.
// The parameters were tuned on the practice window (grid over spans, gaps and
// stops, 324 runs, then a second stage over size, stop and cooldown): the
// chosen point sits on a flat plateau (neighbouring stops 3-6% and cooldowns
// 0-8 all score within 0.005), not a sharp peak, and a never-sell variant
// scores higher on practice (1.048) but was rejected: practice was a steady
// alt uptrend, and a bot with no exit would ride a down move in the unseen
// final window with nothing to cut it.
//
// Sizing needs total holdings E (BTC balance plus positions at latest closes),
// so the bot replays the ledger itself in BigInt, exactly as the rules state
// it: a buy's spend is floor(E * pct / 100) and fills at the next candle's
// open less the 0.3% fee; a sell's quantity is floor(E * pct / 100) worth at
// the latest close, capped at the position. A pending order settles when the
// asset's next line arrives (its open is the fill price); a line arriving
// later than t + 15 minutes means the order was rejected for no candle.
// Positions of the other assets are valued at their latest known closes, so
// E is exact except for fills of other assets earlier in the same step, which
// the bot only learns when their lines arrive; the buy guard keeps total
// pending buys under 80% of the tracked BTC balance to absorb that lag.

const STEP_MS = 15 * 60 * 1000;
const START_PBTC = 1_000_000_000_000n;
const QTY_PER_UNIT = 1_000_000_000_000n;
const FEE_NUM = 9970n;
const FEE_DEN = 10_000n;

const FAST_SPAN = 8;
const SLOW_SPAN = 32;
const BUY_GAP = 0.004;
const SELL_GAP = -0.003;
const STOP_DROP = 0.04;
const BUY_PCT = 30;
const SELL_PCT = 100;
const COOLDOWN_STEPS = 4;

const HOLD_LINE = '{"action":"hold"}\n';

const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;
const valueOf = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;

interface AssetState {
  fast: number; // EMA of log close, span FAST_SPAN
  slow: number; // EMA of log close, span SLOW_SPAN
  seen: number; // closes seen
  held: boolean; // a position is (believed) held
  peakLog: number; // highest log close since entry
  cooldown: number; // steps left before this asset may be bought again
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
}

const states = new Map<string, AssetState>();
let btc = START_PBTC;
const qty = new Map<string, bigint>();
const latest = new Map<string, bigint>();

function stateFor(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { fast: 0, slow: 0, seen: 0, held: false, peakLog: -Infinity, cooldown: 0, pending: null };
    states.set(asset, s);
  }
  return s;
}

/** Total holdings E: BTC balance plus every position at its latest close. */
function totalHoldings(): bigint {
  let e = btc;
  for (const [a, q] of qty) {
    if (q > 0n) e += valueOf(q, latest.get(a)!);
  }
  return e;
}

/** Settle this asset's pending order against the line just arrived. */
function settle(asset: string, st: AssetState, t: number, open: bigint): void {
  const p = st.pending;
  if (p === null) return;
  st.pending = null;
  if (t !== p.t + STEP_MS) return; // arrived late: rejected (no candle), nothing changed
  if (p.side === 'buy') {
    const q = (afterFee(p.amount) * QTY_PER_UNIT) / open;
    if (q === 0n) return; // rejected (zero qty), no BTC moves
    btc -= p.amount;
    qty.set(asset, (qty.get(asset) ?? 0n) + q);
    st.held = true;
    st.peakLog = Math.log(Number(open));
  } else {
    const gross = valueOf(p.amount, open);
    btc += afterFee(gross);
    qty.set(asset, (qty.get(asset) ?? 0n) - p.amount);
    if ((qty.get(asset) ?? 0n) === 0n) st.held = false;
  }
}

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD_LINE;
  }
  if (c === null || typeof c !== 'object') return HOLD_LINE;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD_LINE;
  }
  const a = asset as string;
  const tt = t as number;
  const o = BigInt(open as string);
  const k = BigInt(close as string);
  if (o <= 0n || k <= 0n) return HOLD_LINE;

  const st = stateFor(a);
  settle(a, st, tt, o);
  latest.set(a, k);
  if (st.cooldown > 0) st.cooldown -= 1;

  // Update the trend averages with this close.
  const lp = Math.log(Number(k));
  if (st.seen === 0) {
    st.fast = lp;
    st.slow = lp;
  } else {
    const af = 2 / (FAST_SPAN + 1);
    const as = 2 / (SLOW_SPAN + 1);
    st.fast += af * (lp - st.fast);
    st.slow += as * (lp - st.slow);
  }
  st.seen += 1;
  if (st.held && lp > st.peakLog) st.peakLog = lp;

  if (st.seen < SLOW_SPAN) return HOLD_LINE; // warmup: the slow average is not meaningful yet
  const gap = st.fast - st.slow;

  const e = totalHoldings();
  if (st.held) {
    const stopHit = lp < st.peakLog + Math.log(1 - STOP_DROP);
    if (gap < SELL_GAP || stopHit) {
      const held = qty.get(a) ?? 0n;
      const selling = st.pending !== null && st.pending.side === 'sell' ? st.pending.amount : 0n;
      const left = held - selling;
      if (left <= 0n) return HOLD_LINE;
      const want = (e * BigInt(SELL_PCT)) / 100n;
      let q = (want * QTY_PER_UNIT) / k;
      if (q <= 0n) return HOLD_LINE;
      if (q > left) q = left;
      st.pending = { side: 'sell', amount: q, t: tt };
      st.held = false;
      st.cooldown = COOLDOWN_STEPS;
      return `{"action":"sell","pct":${SELL_PCT}}\n`;
    }
    return HOLD_LINE;
  }

  // Not holding: buy on a clear uptrend, after any cooldown, if the BTC is there.
  if (st.pending !== null || st.cooldown > 0) return HOLD_LINE;
  if (gap <= BUY_GAP) return HOLD_LINE;
  const spend = (e * BigInt(BUY_PCT)) / 100n;
  if (spend <= 0n) return HOLD_LINE;
  let waiting = 0n;
  for (const s of states.values()) {
    if (s.pending !== null && s.pending.side === 'buy') waiting += s.pending.amount;
  }
  if (spend + waiting > (btc * 80n) / 100n) return HOLD_LINE;
  st.pending = { side: 'buy', amount: spend, t: tt };
  st.peakLog = lp;
  return `{"action":"buy","pct":${BUY_PCT}}\n`;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
