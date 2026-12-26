import { getBacktestCandles, upsertCandles } from "@/lib/candle-store";
import { breakout15, fadeSpike, trendFollow, newsOnly, type StrategyCtx, type StrategyOutput } from "@/lib/strategies";
import type { BacktestResult, BacktestTrade, Candle, PairConfig, RiskConfig, SimTrade, StrategyId } from "@/types";

export interface BacktestParams {
  strategy: StrategyId;
  symbol: string;
  startDate?: Date;
  endDate?: Date;
  initialCapital: number;
  pairs: PairConfig[];
  riskConfig: RiskConfig;
  bridgeUrl: string;
  /** Where the candles came from (reported to the caller). */
  source?: "db" | "bridge";
}

const STRAT_FNS: Record<StrategyId, (ctx: StrategyCtx) => StrategyOutput> = {
  "breakout15": breakout15,
  "fade-spike": fadeSpike,
  "trend-follow": trendFollow,
  "news-only": newsOnly,
};

/** Pip size for a pair based on digit count. */
function pipSizeFor(pair: PairConfig): number {
  return pair.digits === 3 ? 0.01 : pair.digits === 2 ? 0.1 : 0.0001;
}

function round(v: number, digits: number): number {
  return Number(v.toFixed(digits));
}

/**
 * Run a step-by-step backtest over historical candles pulled from the bridge.
 *
 * Strategy: walk forward candle-by-candle on the M15 series. At each step
 * (after a warmup of 30 candles) we ask the chosen strategy for a signal and
 * either (a) skip if HOLD or already in a position, (b) enter if flat, or
 * (c) exit on the next candle's close if SL or TP was hit intrabar.
 *
 * No DB writes — caller persists.
 */
export async function runBacktest(params: BacktestParams): Promise<BacktestResult> {
  const pair = params.pairs.find((p) => p.symbol === params.symbol) ?? params.pairs[0];
  const empty: BacktestResult = {
    strategy: params.strategy,
    symbol: params.symbol,
    startDate: (params.startDate ?? new Date(0)).toISOString(),
    endDate: (params.endDate ?? new Date()).toISOString(),
    initialCapital: params.initialCapital,
    finalCapital: params.initialCapital,
    totalTrades: 0,
    winRate: 0,
    maxDrawdown: 0,
    profitFactor: 0,
    sharpeRatio: 0,
    equityCurve: [{ time: new Date().toISOString(), equity: params.initialCapital }],
    trades: [],
  };
  if (!pair) return empty;

  const r = await getBacktestCandles(params.bridgeUrl, params.symbol, "M15", {
    from: params.startDate,
    to: params.endDate,
    count: 5000,
  });
  params.source = r.source;
  const candles: Candle[] = r.candles;
  // Persist bridge candles so the DB history keeps growing on every backtest.
  if (r.source === "bridge" && candles.length > 0) {
    upsertCandles(params.symbol, "M15", candles).catch(() => {});
  }
  const pipSize = pipSizeFor(pair);
  const digits = pair.digits;
  const stratFn = STRAT_FNS[params.strategy];

  // Apply date-range filter (best-effort — the bridge doesn't support date queries,
  // so we filter the candles client-side by their unix timestamp).
  const startSec = params.startDate ? Math.floor(params.startDate.getTime() / 1000) : 0;
  const endSec = params.endDate ? Math.floor(params.endDate.getTime() / 1000) : Number.MAX_SAFE_INTEGER;
  const series = candles.filter((c) => c.time >= startSec && c.time <= endSec);

  let equity = params.initialCapital;
  let peakEquity = params.initialCapital;
  const equityCurve: { time: string; equity: number }[] = [];
  const simTrades: SimTrade[] = [];

  type OpenPos = {
    side: "BUY" | "SELL";
    entryTime: number;
    entryPrice: number;
    lots: number;
    sl: number;
    tp: number;
  };
  let openPos: OpenPos | null = null;

  /** Drawdown ladder multiplier (matches risk.ts sizeMultiplier). */
  function ddMultiplier(ddPct: number): number {
    if (ddPct <= params.riskConfig.ddMinPct) return 0.25;
    if (ddPct <= params.riskConfig.ddHalvePct) return 0.5;
    return 1;
  }

  const WARMUP = 30;
  for (let i = WARMUP; i < series.length; i++) {
    // Stop if equity wiped out.
    if (equity <= 0) {
      equityCurve.push({ time: new Date(series[i].time * 1000).toISOString(), equity: 0 });
      continue;
    }

    const slice = series.slice(Math.max(0, i - 100), i + 1);
    const cur = slice[slice.length - 1];

    // First: mark-to-market exit checks against the current candle's high/low.
    if (openPos) {
      let exitPrice: number | null = null;
      let reason = "";
      if (openPos.side === "BUY") {
        if (openPos.sl > 0 && cur.low <= openPos.sl) {
          exitPrice = openPos.sl;
          reason = "SL hit";
        } else if (openPos.tp > 0 && cur.high >= openPos.tp) {
          exitPrice = openPos.tp;
          reason = "TP hit";
        }
      } else {
        if (openPos.sl > 0 && cur.high >= openPos.sl) {
          exitPrice = openPos.sl;
          reason = "SL hit";
        } else if (openPos.tp > 0 && cur.low <= openPos.tp) {
          exitPrice = openPos.tp;
          reason = "TP hit";
        }
      }
      if (exitPrice !== null) {
        const dir = openPos.side === "BUY" ? 1 : -1;
        const profitPips = (exitPrice - openPos.entryPrice) * dir / pipSize;
        const profit = profitPips * pair.pipValue * openPos.lots;
        equity += profit;
        if (equity > peakEquity) peakEquity = equity;
        simTrades.push({
          side: openPos.side,
          entryTime: openPos.entryTime,
          exitTime: cur.time,
          entryPrice: round(openPos.entryPrice, digits),
          exitPrice: round(exitPrice, digits),
          lots: openPos.lots,
          profit: round(profit, 2),
          pips: round(profitPips, 1),
          reason,
        });
        openPos = null;
      }
    }

    // If still in a position, no new entry.
    if (openPos) {
      equityCurve.push({ time: new Date(cur.time * 1000).toISOString(), equity: round(equity, 2) });
      continue;
    }

    // If equity wiped out, stop opening new trades.
    if (equity <= 0) {
      equityCurve.push({ time: new Date(cur.time * 1000).toISOString(), equity: 0 });
      continue;
    }

    // Compute drawdown multiplier dynamically.
    const ddPct = peakEquity > 0 ? ((equity - peakEquity) / peakEquity) * 100 : 0;
    const mult = ddMultiplier(ddPct);

    // Build a strategy context for the slice and ask for a signal.
    const ctx: StrategyCtx = {
      candlesM15: slice,
      candlesM5: slice,
      candlesM1: slice,
      news: [],
      currentPrice: cur.close,
      maxSlPips: pair.maxSlPips,
      targetPips: pair.targetPips,
      pipSize,
      digits,
      equity,
      riskPercent: params.riskConfig.riskPercent,
      pipValue: pair.pipValue,
      sizeMultiplier: mult,
    };
    let out: StrategyOutput;
    try {
      out = stratFn(ctx);
    } catch {
      out = { notes: "strategy threw", signal: { action: "HOLD", confidence: 0, entry: cur.close, sl: 0, tp: 0, lots: 0, reasoning: "", strategy_used: "" } };
    }
    const sig = out.signal;
    if (sig.action === "HOLD" || sig.lots <= 0) {
      equityCurve.push({ time: new Date(cur.time * 1000).toISOString(), equity: round(equity, 2) });
      continue;
    }
    if (sig.sl <= 0 || sig.tp <= 0) {
      equityCurve.push({ time: new Date(cur.time * 1000).toISOString(), equity: round(equity, 2) });
      continue;
    }
    openPos = {
      side: sig.action as "BUY" | "SELL",
      entryTime: cur.time,
      entryPrice: sig.entry || cur.close,
      lots: sig.lots,
      sl: sig.sl,
      tp: sig.tp,
    };
    equityCurve.push({ time: new Date(cur.time * 1000).toISOString(), equity: round(equity, 2) });
  }

  // Close any dangling position at the last close.
  if (openPos) {
    const last = series[series.length - 1];
    if (last) {
      const dir = openPos.side === "BUY" ? 1 : -1;
      const profitPips = (last.close - openPos.entryPrice) * dir / pipSize;
      const profit = profitPips * pair.pipValue * openPos.lots;
      equity += profit;
      simTrades.push({
        side: openPos.side,
        entryTime: openPos.entryTime,
        exitTime: last.time,
        entryPrice: round(openPos.entryPrice, digits),
        exitPrice: round(last.close, digits),
        lots: openPos.lots,
        profit: round(profit, 2),
        pips: round(profitPips, 1),
        reason: "end-of-backtest",
      });
    }
  }

  // Stats
  const wins = simTrades.filter((t) => t.profit > 0).length;
  const losses = simTrades.filter((t) => t.profit < 0).length;
  const grossWin = simTrades.filter((t) => t.profit > 0).reduce((s, t) => s + t.profit, 0);
  const grossLoss = Math.abs(simTrades.filter((t) => t.profit < 0).reduce((s, t) => s + t.profit, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;

  let peak = equityCurve[0]?.equity ?? equity;
  let maxDd = 0;
  for (const pt of equityCurve) {
    if (pt.equity > peak) peak = pt.equity;
    const dd = peak > 0 ? ((pt.equity - peak) / peak) * 100 : 0;
    if (dd < maxDd) maxDd = dd;
  }

  // Sharpe: per-step returns, annualized assuming ~4 trades/day x 252 days.
  const rets: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1]?.equity || 1;
    if (prev > 0) rets.push((equityCurve[i].equity - prev) / prev);
  }
  const mean = rets.length ? rets.reduce((s, x) => s + x, 0) / rets.length : 0;
  const variance = rets.length
    ? rets.reduce((s, x) => s + (x - mean) * (x - mean), 0) / rets.length
    : 0;
  const std = Math.sqrt(variance);
  const sharpe = std > 0 ? (mean / std) * Math.sqrt(252 * 4) : 0;

  // Project SimTrade[] into the FE's BacktestTrade[] shape.
  const trades: BacktestTrade[] = simTrades.map((t) => ({
    time: new Date(t.entryTime * 1000).toISOString(),
    side: t.side,
    lots: t.lots,
    entry: t.entryPrice,
    exit: t.exitPrice,
    profit: t.profit,
  }));

  return {
    strategy: params.strategy,
    symbol: params.symbol,
    startDate: (params.startDate ?? new Date(0)).toISOString(),
    endDate: (params.endDate ?? new Date()).toISOString(),
    initialCapital: params.initialCapital,
    finalCapital: round(equity, 2),
    totalTrades: simTrades.length,
    winRate: simTrades.length > 0 ? Math.round((wins / simTrades.length) * 1000) / 1000 : 0,
    maxDrawdown: round(maxDd, 2),
    profitFactor: round(profitFactor, 2),
    sharpeRatio: round(sharpe, 2),
    equityCurve,
    trades,
    source: params.source ?? "bridge",
  };
}
