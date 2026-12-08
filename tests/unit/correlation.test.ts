import { describe, expect, it } from "vitest";
import {
  currencyExposure,
  correlation,
  correlationWarning,
  CORRELATION_MATRIX,
} from "@/lib/correlation";
import type { Mt5Position, PairConfig } from "@/types";

const PAIRS: PairConfig[] = [
  { symbol: "XAUUSD", display: "XAU/USD", targetPips: 25, maxSlPips: 40, pipValue: 10, digits: 2, active: true },
  { symbol: "EURUSD", display: "EUR/USD", targetPips: 12, maxSlPips: 15, pipValue: 10, digits: 5, active: true },
  { symbol: "GBPUSD", display: "GBP/USD", targetPips: 20, maxSlPips: 15, pipValue: 10, digits: 5, active: true },
  { symbol: "USDJPY", display: "USD/JPY", targetPips: 18, maxSlPips: 15, pipValue: 9.1, digits: 3, active: true },
];

function pos(
  ticket: number,
  symbol: string,
  type: "BUY" | "SELL",
  volume: number,
  openPrice: number
): Mt5Position {
  return {
    ticket,
    symbol,
    type,
    volume,
    openPrice,
    sl: 0,
    tp: 0,
    profit: 0,
    openTime: new Date(),
    swap: 0,
    comment: "",
  };
}

describe("CORRELATION_MATRIX", () => {
  it("defines all four supported pairs", () => {
    expect(Object.keys(CORRELATION_MATRIX).sort()).toEqual(
      ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD"]
    );
  });

  it("has self-correlation = 1", () => {
    for (const k of Object.keys(CORRELATION_MATRIX)) {
      expect(CORRELATION_MATRIX[k][k]).toBe(1);
    }
  });

  it("EURUSD vs GBPUSD = 0.85 (high positive)", () => {
    expect(CORRELATION_MATRIX.EURUSD.GBPUSD).toBe(0.85);
  });

  it("EURUSD vs USDJPY = -0.65 (negative)", () => {
    expect(CORRELATION_MATRIX.EURUSD.USDJPY).toBe(-0.65);
  });
});

describe("correlation", () => {
  it("returns 1 for same symbol", () => {
    expect(correlation("EURUSD", "EURUSD")).toBe(1);
  });
  it("returns 0 for unknown symbol", () => {
    expect(correlation("UNKNOWN", "EURUSD")).toBe(0);
  });
  it("returns the matrix value", () => {
    expect(correlation("XAUUSD", "EURUSD")).toBe(0.45);
  });
});

describe("currencyExposure", () => {
  it("BUY XAUUSD 0.10 -> +XAU exposure, -USD exposure", () => {
    const e = currencyExposure([pos(1, "XAUUSD", "BUY", 0.1, 2345.5)], PAIRS, 10000);
    // notional = 2345.5 * 0.1 * 100 = 23455; pct = 23455/10000*100 = 234.55
    expect(e.XAU).toBeCloseTo(234.55, 1);
    expect(e.USD).toBeCloseTo(-234.55, 1);
    expect(e.EUR).toBe(0);
    expect(e.GBP).toBe(0);
    expect(e.JPY).toBe(0);
  });

  it("SELL XAUUSD -> -XAU, +USD", () => {
    const e = currencyExposure([pos(2, "XAUUSD", "SELL", 0.1, 2345.5)], PAIRS, 10000);
    expect(e.XAU).toBeCloseTo(-234.55, 1);
    expect(e.USD).toBeCloseTo(234.55, 1);
  });

  it("BUY EURUSD -> +EUR, -USD", () => {
    const e = currencyExposure([pos(3, "EURUSD", "BUY", 0.1, 1.085)], PAIRS, 10000);
    // notional = 1.085 * 0.1 * 100000 = 10850; pct = 108.5
    expect(e.EUR).toBeCloseTo(108.5, 1);
    expect(e.USD).toBeCloseTo(-108.5, 1);
  });

  it("BUY USDJPY -> +USD, -JPY", () => {
    const e = currencyExposure([pos(4, "USDJPY", "BUY", 0.1, 150.0)], PAIRS, 10000);
    // notional = 150 * 0.1 * 100000 = 1500000; pct = 15000 -> rounded
    expect(e.USD).toBeCloseTo(15000, 0);
    expect(e.JPY).toBeCloseTo(-15000, 0);
  });

  it("BUY EURUSD + BUY GBPUSD -> both long USD-short, correlated", () => {
    const e = currencyExposure(
      [pos(5, "EURUSD", "BUY", 0.1, 1.085), pos(6, "GBPUSD", "BUY", 0.1, 1.27)],
      PAIRS,
      10000
    );
    expect(e.EUR).toBeGreaterThan(0);
    expect(e.GBP).toBeGreaterThan(0);
    expect(e.USD).toBeLessThan(0); // both contribute negative USD
  });

  it("returns all zeros when equity <= 0", () => {
    const e = currencyExposure([pos(7, "XAUUSD", "BUY", 0.1, 2345.5)], PAIRS, 0);
    expect(e).toEqual({ USD: 0, EUR: 0, GBP: 0, JPY: 0, XAU: 0 });
  });

  it("returns all zeros for empty positions", () => {
    const e = currencyExposure([], PAIRS, 10000);
    expect(e).toEqual({ USD: 0, EUR: 0, GBP: 0, JPY: 0, XAU: 0 });
  });

  it("rounds each value to 2 decimals", () => {
    const e = currencyExposure([pos(8, "XAUUSD", "BUY", 0.13, 2345.5)], PAIRS, 10000);
    for (const v of Object.values(e)) {
      // Check rounding: value * 100 should be an integer.
      expect(Math.round(v * 100)).toBe(v * 100);
    }
  });
});

describe("correlationWarning", () => {
  it("existing BUY EURUSD, new BUY GBPUSD -> warning (correlation 0.85, same bias)", () => {
    const positions = [pos(1, "EURUSD", "BUY", 0.1, 1.085)];
    const w = correlationWarning(positions, "GBPUSD", "BUY", PAIRS);
    expect(w).not.toBeNull();
    expect(w).toMatch(/correlation/);
    expect(w).toMatch(/0.85/);
  });

  it("existing BUY EURUSD, new SELL GBPUSD -> no warning (opposite bias)", () => {
    const positions = [pos(2, "EURUSD", "BUY", 0.1, 1.085)];
    const w = correlationWarning(positions, "GBPUSD", "SELL", PAIRS);
    expect(w).toBeNull();
  });

  it("existing BUY XAUUSD, new SELL EURUSD -> no warning (different direction bias)", () => {
    // XAUUSD vs EURUSD = 0.45 (< 0.7 threshold) -> skip entirely.
    const positions = [pos(3, "XAUUSD", "BUY", 0.1, 2345.5)];
    const w = correlationWarning(positions, "EURUSD", "SELL", PAIRS);
    expect(w).toBeNull();
  });

  it("existing BUY EURUSD, new BUY USDJPY -> warning (correlation -0.65... wait threshold 0.7)", () => {
    // |−0.65| = 0.65 < 0.7 -> no warning.
    const positions = [pos(4, "EURUSD", "BUY", 0.1, 1.085)];
    const w = correlationWarning(positions, "USDJPY", "BUY", PAIRS);
    expect(w).toBeNull();
  });

  it("returns null when there are no existing positions", () => {
    expect(correlationWarning([], "EURUSD", "BUY", PAIRS)).toBeNull();
  });

  it("skips positions in the same symbol (no self-warning)", () => {
    const positions = [pos(5, "EURUSD", "BUY", 0.1, 1.085)];
    expect(correlationWarning(positions, "EURUSD", "BUY", PAIRS)).toBeNull();
  });

  it("warning mentions the existing symbol + ticket", () => {
    const positions = [pos(99, "GBPUSD", "BUY", 0.1, 1.27)];
    const w = correlationWarning(positions, "EURUSD", "BUY", PAIRS);
    expect(w).not.toBeNull();
    expect(w).toMatch(/GBPUSD/);
    expect(w).toMatch(/99/);
  });
});
