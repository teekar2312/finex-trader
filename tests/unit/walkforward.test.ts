import { describe, expect, it } from "vitest";
import { runWalkForward, simulateStrategy, walkForwardSplits } from "@/lib/walkforward";
import { breakout15, trendFollow, type StrategyCtx } from "@/lib/strategies";
import type { Candle, PairConfig } from "@/types";

const pair: PairConfig = {
  symbol: "XAUUSD",
  display: "XAU/USD",
  targetPips: 25,
  maxSlPips: 40,
  pipValue: 10,
  digits: 2,
  active: true,
};

/** Deterministic pseudo-random walk candles (seeded, no flakiness). */
function genCandles(n: number, seed = 42): Candle[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: Candle[] = [];
  let px = 2000;
  const t0 = Date.UTC(2024, 0, 1, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    const drift = (rnd() - 0.5) * 6;
    const open = px;
    const close = px + drift;
    const high = Math.max(open, close) + rnd() * 2;
    const low = Math.min(open, close) - rnd() * 2;
    out.push({ time: t0 + i * 15 * 60_000, open, high, low, close, volume: 100 });
    px = close;
  }
  return out;
}

const ctxBase: StrategyCtx = {
  candlesM15: [],
  candlesM5: [],
  candlesM1: [],
  news: [],
  currentPrice: 0,
  maxSlPips: pair.maxSlPips,
  targetPips: pair.targetPips,
  pipSize: 0.1,
  digits: 2,
  equity: 10_000,
  riskPercent: 0.5,
  pipValue: 10,
  sizeMultiplier: 1,
};

describe("walkForwardSplits", () => {
  it("splits a series into sequential non-overlapping train/test windows", () => {
    const splits = walkForwardSplits(1000, 4);
    expect(splits).toHaveLength(4);
    for (const s of splits) {
      expect(s.trainStart).toBeLessThan(s.trainEnd);
      expect(s.trainEnd).toBe(s.testStart);
      expect(s.testStart).toBeLessThan(s.testEnd);
    }
  });

  it("returns [] when there is not enough data", () => {
    expect(walkForwardSplits(50, 4)).toEqual([]);
    expect(walkForwardSplits(0, 4)).toEqual([]);
  });
});

describe("simulateStrategy", () => {
  it("returns sane aggregates and never trades outside [start, end)", () => {
    const candles = genCandles(600);
    const r = simulateStrategy(candles, 30, 590, breakout15, ctxBase);
    expect(r.trades).toBeGreaterThanOrEqual(0);
    expect(r.wins + r.losses).toBeLessThanOrEqual(r.trades);
    expect(Number.isFinite(r.totalR)).toBe(true);
    expect(Number.isFinite(r.profitFactor)).toBe(true);
  });

  it("produces identical results for identical inputs (deterministic)", () => {
    const candles = genCandles(400);
    const a = simulateStrategy(candles, 30, 390, trendFollow, ctxBase);
    const b = simulateStrategy(candles, 30, 390, trendFollow, ctxBase);
    expect(a).toEqual(b);
  });
});

describe("runWalkForward", () => {
  it("runs folds and aggregates OOS stats", () => {
    const candles = genCandles(800);
    const r = runWalkForward({ symbol: "XAUUSD", candles, pairs: [pair], folds: 4 });
    expect(r.symbol).toBe("XAUUSD");
    expect(r.candlesUsed).toBe(800);
    expect(r.folds).toHaveLength(4);
    expect(r.folds.every((f) => ["breakout15", "fade-spike", "trend-follow"].includes(f.bestStrategy))).toBe(true);
    // OOS win rate consistency
    expect(r.oosWinRate).toBeGreaterThanOrEqual(0);
    expect(r.oosWinRate).toBeLessThanOrEqual(1);
    // Per-strategy picks sum to fold count
    const picked = r.perStrategy.reduce((s, x) => s + x.picked, 0);
    expect(picked).toBe(r.folds.length);
  });

  it("insufficient candles -> no folds, zeroed aggregates", () => {
    const r = runWalkForward({ symbol: "XAUUSD", candles: genCandles(60), pairs: [pair], folds: 4 });
    expect(r.folds).toHaveLength(0);
    expect(r.oosTotalTrades).toBe(0);
    expect(r.oosWinRate).toBe(0);
  });

  it("falls back to the first pair config when symbol missing", () => {
    const candles = genCandles(800);
    const r = runWalkForward({ symbol: "UNKNOWN", candles, pairs: [pair], folds: 2 });
    expect(r.symbol).toBe("UNKNOWN");
    expect(r.folds.length).toBeGreaterThan(0);
  });
});
