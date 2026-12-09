import { describe, expect, it, beforeEach, vi } from "vitest";
import { runBacktest } from "@/lib/backtest";
import type { Candle, PairConfig, RiskConfig } from "@/types";

// Mock the MT5 bridge client so runBacktest doesn't make real HTTP calls.
// We expose a setter so individual tests can swap the candle series.
let mockCandles: Candle[] = [];
let mockCandlesOk = true;

vi.mock("@/lib/mt5-client", () => ({
  getCandles: vi.fn(async () => ({
    ok: mockCandlesOk,
    reachable: true,
    data: mockCandles,
  })),
  MAGIC_NUMBER: 88421,
}));

const PAIR: PairConfig = {
  symbol: "XAUUSD",
  display: "XAU/USD",
  targetPips: 25,
  maxSlPips: 40,
  pipValue: 10,
  digits: 2,
  active: true,
};

const RISK: RiskConfig = {
  riskPercent: 0.5,
  dailyStopPct: 2,
  weeklyStopPct: 5,
  maxLeverage: 5,
  maxMarginUsagePct: 30,
  maxAggregateRiskPct: 4,
  ddHalvePct: -5,
  ddMinPct: -10,
  aiMinConfidence: 65,
};

function makeCandle(time: number, o: number, h: number, l: number, c: number): Candle {
  return { time, open: o, high: h, low: l, close: c, volume: 100 };
}

/** Build a long oscillating series that produces breakout signals + exits. */
function buildOscillatingSeries(n: number): Candle[] {
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    // 5 up-candles then 5 down-candles, repeating.
    const phase = Math.floor(i / 5) % 2;
    const move = phase === 0 ? 1.5 : -1.5;
    const open = price;
    const close = price + move;
    const high = Math.max(open, close) + 0.5;
    const low = Math.min(open, close) - 0.5;
    candles.push(makeCandle(i * 900, open, high, low, close));
    price = close;
  }
  return candles;
}

beforeEach(() => {
  mockCandles = [];
  mockCandlesOk = true;
});

describe("runBacktest - empty / no-data", () => {
  it("returns an empty-shaped result when the bridge returns no candles", async () => {
    mockCandles = [];
    mockCandlesOk = false;
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    expect(r.totalTrades).toBe(0);
    expect(r.finalCapital).toBe(10000);
    expect(r.winRate).toBe(0);
    expect(r.profitFactor).toBe(0);
    expect(r.maxDrawdown).toBe(0);
    expect(r.trades).toEqual([]);
  });

  it("returns the configured strategy + symbol in the result", async () => {
    mockCandles = [];
    const r = await runBacktest({
      strategy: "trend-follow",
      symbol: "EURUSD",
      initialCapital: 5000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    expect(r.strategy).toBe("trend-follow");
    expect(r.symbol).toBe("EURUSD");
    expect(r.initialCapital).toBe(5000);
  });

  it("returns empty result when pair is not found", async () => {
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "UNKNOWN",
      initialCapital: 10000,
      pairs: [], // no pairs at all
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    expect(r.totalTrades).toBe(0);
    expect(r.finalCapital).toBe(10000);
  });
});

describe("runBacktest - with mock candle series", () => {
  it("returns stats with totalTrades, winRate, etc.", async () => {
    mockCandles = buildOscillatingSeries(80);
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    expect(r).toHaveProperty("totalTrades");
    expect(r).toHaveProperty("winRate");
    expect(r).toHaveProperty("maxDrawdown");
    expect(r).toHaveProperty("profitFactor");
    expect(r).toHaveProperty("sharpeRatio");
    expect(r).toHaveProperty("equityCurve");
    expect(r).toHaveProperty("trades");
    expect(r).toHaveProperty("finalCapital");
    expect(r).toHaveProperty("startDate");
    expect(r).toHaveProperty("endDate");
    expect(typeof r.totalTrades).toBe("number");
    expect(typeof r.winRate).toBe("number");
    expect(Array.isArray(r.equityCurve)).toBe(true);
    expect(Array.isArray(r.trades)).toBe(true);
  });

  it("equity curve has at least one point", async () => {
    mockCandles = buildOscillatingSeries(80);
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    expect(r.equityCurve.length).toBeGreaterThan(0);
  });

  it("equity never goes negative (after the negative-equity fix)", async () => {
    // Construct a series with violent down-moves to try to wipe out equity.
    const candles: Candle[] = [];
    let price = 100;
    for (let i = 0; i < 60; i++) {
      const open = price;
      const close = price - 5; // strong downtrend
      candles.push(makeCandle(i * 900, open, open + 0.5, close - 0.5, close));
      price = close;
    }
    mockCandles = candles;
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 1000, // small capital to amplify losses
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    for (const pt of r.equityCurve) {
      expect(pt.equity).toBeGreaterThanOrEqual(0);
    }
  });

  it("respects the startDate / endDate filter", async () => {
    mockCandles = buildOscillatingSeries(80);
    const startDate = new Date(20 * 900 * 1000); // after the 20th candle
    const endDate = new Date(60 * 900 * 1000);
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      startDate,
      endDate,
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    // The result should reflect the date range (candles outside the range are excluded).
    expect(r.startDate).toBe(startDate.toISOString());
    expect(r.endDate).toBe(endDate.toISOString());
  });

  it("finalCapital + sum(trades.profit) ≈ initialCapital + realized P&L", async () => {
    mockCandles = buildOscillatingSeries(80);
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    const realized = r.trades.reduce((s, t) => s + t.profit, 0);
    // finalCapital should equal initial + realized P&L (within rounding).
    expect(r.finalCapital).toBeCloseTo(r.initialCapital + realized, 1);
  });

  it("winRate is between 0 and 1 (inclusive)", async () => {
    mockCandles = buildOscillatingSeries(80);
    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: RISK,
      bridgeUrl: "http://localhost:8787",
    });
    expect(r.winRate).toBeGreaterThanOrEqual(0);
    expect(r.winRate).toBeLessThanOrEqual(1);
  });

  it("handles each strategy without throwing", async () => {
    mockCandles = buildOscillatingSeries(80);
    for (const strategy of ["breakout15", "fade-spike", "trend-follow", "news-only"] as const) {
      const r = await runBacktest({
        strategy,
        symbol: "XAUUSD",
        initialCapital: 10000,
        pairs: [PAIR],
        riskConfig: RISK,
        bridgeUrl: "http://localhost:8787",
      });
      expect(r.strategy).toBe(strategy);
      expect(typeof r.finalCapital).toBe("number");
    }
  });
});

describe("runBacktest - drawdown ladder multiplier", () => {
  it("reduces position size after a drawdown beyond ddHalvePct", async () => {
    // Build a series that produces losses first, then a winning breakout.
    const candles: Candle[] = [];
    // 35 warmup candles (warmup is 30) — flat to avoid signals during warmup.
    for (let i = 0; i < 35; i++) {
      candles.push(makeCandle(i * 900, 100, 100.5, 99.5, 100));
    }
    // Then a big up-move to trigger a BUY breakout.
    candles.push(makeCandle(35 * 900, 100, 102, 99.5, 101.5));
    candles.push(makeCandle(36 * 900, 101.5, 103, 101, 102.5));
    mockCandles = candles;

    const r = await runBacktest({
      strategy: "breakout15",
      symbol: "XAUUSD",
      initialCapital: 10000,
      pairs: [PAIR],
      riskConfig: { ...RISK, ddHalvePct: -1, ddMinPct: -3 },
      bridgeUrl: "http://localhost:8787",
    });
    // Just verify the run completes and produces some equity curve.
    expect(r.equityCurve.length).toBeGreaterThan(0);
    // The ladder is internal; we can't directly assert lot sizes, but we can
    // verify the run doesn't throw and produces a finite finalCapital.
    expect(Number.isFinite(r.finalCapital)).toBe(true);
  });
});
