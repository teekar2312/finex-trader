import { breakout15, fadeSpike, trendFollow, type StrategyCtx, type StrategyOutput } from "@/lib/strategies";
import type { Candle, PairConfig, StrategyId, WalkForwardFold, WalkForwardResult } from "@/types";

/**
 * Walk-forward strategy selection.
 *
 * Rather than trusting a single in-sample backtest, split the candle series
 * into sequential folds; on each fold's TRAIN window pick the strategy with
 * the best risk-adjusted result, then evaluate that pick on the following
 * TEST window (out-of-sample). The aggregate OOS numbers tell you whether
 * "pick the recent winner" has any real edge — and which strategy earns its
 * place in live rotation.
 *
 * Profits are measured in R-multiples (pips / stopPips) so strategies with
 * different stop distances remain comparable. The news-only strategy is
 * excluded: its edge comes from news timing, not price history.
 */

const WF_STRATEGIES: { id: StrategyId; fn: (ctx: StrategyCtx) => StrategyOutput }[] = [
  { id: "breakout15", fn: breakout15 },
  { id: "fade-spike", fn: fadeSpike },
  { id: "trend-follow", fn: trendFollow },
];

export interface FoldSplit {
  trainStart: number;
  trainEnd: number; // exclusive
  testStart: number;
  testEnd: number; // exclusive
}

/** Split a series of `total` candles into `folds` sequential train/test windows. */
export function walkForwardSplits(total: number, folds: number, warmup = 30): FoldSplit[] {
  if (total < (warmup + 10) * (folds + 1)) return [];
  const usable = total - warmup;
  const foldSize = Math.floor(usable / (folds + 1));
  if (foldSize < 10) return [];
  const out: FoldSplit[] = [];
  for (let f = 0; f < folds; f++) {
    const trainStart = warmup + f * foldSize;
    const trainEnd = trainStart + foldSize;
    const testEnd = Math.min(total, trainEnd + foldSize);
    out.push({ trainStart, trainEnd, testStart: trainEnd, testEnd });
  }
  return out;
}

export interface SimResult {
  trades: number;
  wins: number;
  losses: number;
  totalR: number;
  profitFactor: number;
}

/** Compact fixed-risk simulator: entry at signal candle close, SL/TP intrabar. */
export function simulateStrategy(
  series: Candle[],
  start: number,
  end: number,
  fn: (ctx: StrategyCtx) => StrategyOutput,
  ctxBase: StrategyCtx
): SimResult {
  let trades = 0;
  let wins = 0;
  let losses = 0;
  let totalR = 0;
  let grossWin = 0;
  let grossLoss = 0;

  type Open = { side: "BUY" | "SELL"; entry: number; sl: number; tp: number; stopPips: number };
  let open: Open | null = null;

  for (let i = start; i < end && i < series.length; i++) {
    const cur = series[i];

    if (open) {
      let exitPrice: number | null = null;
      if (open.side === "BUY") {
        if (open.sl > 0 && cur.low <= open.sl) exitPrice = open.sl;
        else if (open.tp > 0 && cur.high >= open.tp) exitPrice = open.tp;
      } else {
        if (open.sl > 0 && cur.high >= open.sl) exitPrice = open.sl;
        else if (open.tp > 0 && cur.low <= open.tp) exitPrice = open.tp;
      }
      if (exitPrice !== null) {
        const dir = open.side === "BUY" ? 1 : -1;
        const pips = ((exitPrice - open.entry) * dir) / ctxBase.pipSize;
        const r = open.stopPips > 0 ? pips / open.stopPips : 0;
        totalR += r;
        if (r > 0) {
          wins++;
          grossWin += r;
        } else if (r < 0) {
          losses++;
          grossLoss += Math.abs(r);
        }
        trades++;
        open = null;
      }
      continue; // one position at a time; no same-candle re-entry
    }

    const slice = series.slice(Math.max(0, i - 100), i + 1);
    if (slice.length < 10) continue;
    const ctx: StrategyCtx = { ...ctxBase, candlesM15: slice, candlesM5: slice, candlesM1: slice, currentPrice: cur.close, equity: 10000 };
    let out: StrategyOutput;
    try {
      out = fn(ctx);
    } catch {
      continue;
    }
    const sig = out.signal;
    if (sig.action === "HOLD" || sig.lots <= 0 || sig.sl <= 0 || sig.tp <= 0) continue;
    const stopPips = Math.abs(sig.entry - sig.sl) / ctxBase.pipSize;
    open = { side: sig.action, entry: sig.entry || cur.close, sl: sig.sl, tp: sig.tp, stopPips };
  }

  return {
    trades,
    wins,
    losses,
    totalR: Math.round(totalR * 100) / 100,
    profitFactor: grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : grossWin > 0 ? 99 : 0,
  };
}

export function runWalkForward(params: {
  symbol: string;
  candles: Candle[];
  pairs: PairConfig[];
  folds?: number;
}): WalkForwardResult {
  const folds = params.folds ?? 4;
  const pair = params.pairs.find((p) => p.symbol === params.symbol) ?? params.pairs[0];
  const pipSize = pair ? (pair.digits === 3 ? 0.01 : pair.digits === 2 ? 0.1 : 0.0001) : 0.0001;
  const ctxBase: StrategyCtx = {
    candlesM15: [],
    candlesM5: [],
    candlesM1: [],
    news: [],
    currentPrice: 0,
    maxSlPips: pair?.maxSlPips ?? 15,
    targetPips: pair?.targetPips ?? 15,
    pipSize,
    digits: pair?.digits ?? 5,
    equity: 10000,
    riskPercent: 0.5,
    pipValue: pair?.pipValue ?? 10,
    sizeMultiplier: 1,
  };

  const splits = walkForwardSplits(params.candles.length, folds);
  const foldResults: WalkForwardFold[] = [];
  const stratStats = new Map<string, { picked: number; testProfit: number }>();
  for (const s of WF_STRATEGIES) stratStats.set(s.id, { picked: 0, testProfit: 0 });

  let oosWins = 0;
  let oosLosses = 0;
  let oosGrossWin = 0;
  let oosGrossLoss = 0;

  for (let f = 0; f < splits.length; f++) {
    const sp = splits[f];
    // Train: rank strategies by totalR (profit factor as tiebreaker).
    let best: { id: StrategyId; totalR: number } | null = null;
    let trainTrades = 0;
    for (const s of WF_STRATEGIES) {
      const sim = simulateStrategy(params.candles, sp.trainStart, sp.trainEnd, s.fn, ctxBase);
      trainTrades = Math.max(trainTrades, sim.trades);
      if (!best || sim.totalR > best.totalR || (sim.totalR === best.totalR && sim.profitFactor > 0)) {
        // strictly greater to avoid flip-flop; keep first on ties
        if (best === null || sim.totalR > best.totalR) best = { id: s.id, totalR: sim.totalR };
      }
    }
    if (!best) continue;

    // Test: evaluate the pick out-of-sample.
    const bestFn = WF_STRATEGIES.find((x) => x.id === best!.id)!.fn;
    const test = simulateStrategy(params.candles, sp.testStart, sp.testEnd, bestFn, ctxBase);

    oosWins += test.wins;
    oosLosses += test.losses;
    // approximate R gross win/loss from profit factor + totalR
    if (test.profitFactor > 0 && test.profitFactor < 99) {
      // solve: gw/gl = pf, gw - gl = totalR
      const gl = test.totalR !== 0 ? Math.abs(test.totalR / (test.profitFactor - 1)) : test.losses;
      const gw = test.profitFactor * gl;
      oosGrossWin += Math.max(0, gw);
      oosGrossLoss += Math.max(0, gl);
    } else if (test.profitFactor >= 99) {
      oosGrossWin += Math.max(0, test.totalR);
    } else {
      oosGrossLoss += Math.abs(Math.min(0, test.totalR));
    }

    const stat = stratStats.get(best.id);
    if (stat) {
      stat.picked++;
      stat.testProfit += test.totalR;
    }

    foldResults.push({
      fold: f + 1,
      trainTrades,
      testTrades: test.trades,
      bestStrategy: best.id,
      trainProfit: best.totalR,
      testProfit: test.totalR,
    });
  }

  const oosTotalTrades = oosWins + oosLosses;
  const oosProfit = Math.round(foldResults.reduce((s2, f2) => s2 + f2.testProfit, 0) * 100) / 100;

  return {
    folds: foldResults,
    oosTotalTrades,
    oosWinRate: oosTotalTrades > 0 ? Math.round((oosWins / oosTotalTrades) * 1000) / 1000 : 0,
    oosProfit,
    oosProfitFactor: oosGrossLoss > 0 ? Math.round((oosGrossWin / oosGrossLoss) * 100) / 100 : oosGrossWin > 0 ? 99 : 0,
    perStrategy: Array.from(stratStats.entries()).map(([strategy, v]) => ({
      strategy,
      picked: v.picked,
      testProfit: Math.round(v.testProfit * 100) / 100,
    })),
    symbol: params.symbol,
    candlesUsed: params.candles.length,
  };
}
