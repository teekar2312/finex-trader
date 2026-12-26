import type { MonteCarloResult } from "@/types";

/**
 * Monte Carlo risk-of-ruin simulation.
 *
 * Given the live win rate and average win/loss (as % of equity risked per
 * trade, from your real trade history), simulate thousands of alternative
 * futures and measure:
 *  - risk of ruin: probability of hitting the ruin threshold (e.g. -20%)
 *  - return distribution: median / mean / p5 / p95 after N trades
 *  - probability of being profitable at all
 *
 * Deterministic PRNG (mulberry32) so results are reproducible and testable.
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function monteCarlo(params: {
  winRate: number; // 0-1
  avgWinPct: number; // avg win as % of equity (e.g. 0.5)
  avgLossPct: number; // avg loss as % of equity (positive number, e.g. 0.5)
  tradesPerSim?: number; // default 100
  simulations?: number; // default 5000
  ruinThresholdPct?: number; // default -20 (equity drawdown %)
  riskPerTradePct?: number; // reported back
  seed?: number;
}): MonteCarloResult {
  const winRate = clamp01(params.winRate);
  const trades = Math.max(10, Math.floor(params.tradesPerSim ?? 100));
  const sims = Math.min(20000, Math.max(100, Math.floor(params.simulations ?? 5000)));
  const ruinLevel = (params.ruinThresholdPct ?? -20) / 100; // e.g. -0.20
  const rnd = mulberry32(params.seed ?? 42);

  const finals: number[] = [];
  let ruined = 0;
  let profitable = 0;

  for (let s = 0; s < sims; s++) {
    let equity = 1; // normalized: start at 100%
    let ruinedThis = false;
    for (let t = 0; t < trades; t++) {
      if (equity <= 1 + ruinLevel) {
        // already at/below ruin level; remaining trades skipped
        ruinedThis = true;
        break;
      }
      const won = rnd() < winRate;
      const deltaPct = won ? params.avgWinPct / 100 : -params.avgLossPct / 100;
      equity *= 1 + deltaPct;
      if (equity <= 1 + ruinLevel) {
        ruinedThis = true;
        break;
      }
    }
    if (ruinedThis) ruined++;
    const finalReturnPct = (equity - 1) * 100;
    finals.push(finalReturnPct);
    if (finalReturnPct > 0) profitable++;
  }

  finals.sort((a, b) => a - b);
  const mean = finals.reduce((s2, x) => s2 + x, 0) / finals.length;

  return {
    simulations: sims,
    tradesPerSim: trades,
    riskPerTradePct: params.riskPerTradePct ?? params.avgLossPct,
    winRate: round4(winRate),
    avgWinPct: params.avgWinPct,
    avgLossPct: params.avgLossPct,
    riskOfRuinPct: round2((ruined / sims) * 100),
    medianReturnPct: round2(percentile(finals, 0.5)),
    meanReturnPct: round2(mean),
    p5ReturnPct: round2(percentile(finals, 0.05)),
    p95ReturnPct: round2(percentile(finals, 0.95)),
    probProfitPct: round2((profitable / sims) * 100),
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}
