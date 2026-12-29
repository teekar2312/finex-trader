import { describe, expect, it } from "vitest";
import { atrPrice, atrPips, dynamicStops, trueRanges } from "@/lib/atr";
import type { Candle } from "@/types";

function candle(o: number, h: number, l: number, c: number, t = 0): Candle {
  return { time: t, open: o, high: h, low: l, close: c, volume: 100 };
}

describe("trueRanges", () => {
  it("computes TR including gaps vs previous close", () => {
    const candles = [
      candle(10, 11, 9, 10.5),     // prev close 10.5
      candle(10.4, 12, 10.4, 11.5), // TR = max(1.6, |12-10.5|=1.5, |10.4-10.5|=0.1) = 1.6
      candle(9.0, 9.2, 8.0, 8.5),   // gap down: TR = max(1.2, |9.2-11.5|=2.3, |8-11.5|=3.5) = 3.5
    ];
    const trs = trueRanges(candles);
    expect(trs).toHaveLength(2);
    expect(trs[0]).toBeCloseTo(1.6, 6);
    expect(trs[1]).toBeCloseTo(3.5, 6);
  });
});

describe("atrPrice / atrPips", () => {
  it("returns 0 for fewer than 2 candles", () => {
    expect(atrPrice([])).toBe(0);
    expect(atrPrice([candle(1, 2, 0.5, 1)])).toBe(0);
  });

  it("ATR is the mean of the last `period` true ranges", () => {
    const candles: Candle[] = [];
    let px = 100;
    for (let i = 0; i < 20; i++) {
      const range = i % 2 === 0 ? 2 : 4; // alternating TR 2 / 4
      candles.push(candle(px, px + range / 2, px - range / 2, px));
      px += 0.01;
    }
    // Last 14 TRs = 7 x 2 + 7 x 4 => mean 3
    expect(atrPrice(candles, 14)).toBeCloseTo(3, 6);
  });

  it("atrPips converts via pipSize (gold 0.1)", () => {
    const candles = [candle(100, 101, 99, 100), candle(100, 100.3, 99.7, 100)];
    // TR = 0.6 -> ATR 0.6 -> /0.1 = 6 pips
    expect(atrPips(candles, 14, 0.1)).toBeCloseTo(6, 6);
  });
});

describe("dynamicStops", () => {
  const params = {
    candles: [candle(100, 102, 98, 100), candle(100, 103, 97, 100)], // TR=6, ATR=6
    atrPeriod: 14,
    atrSlMultiplier: 1.5,
    atrTpMultiplier: 2,
    pipSize: 0.1, // gold
    maxSlPips: 200, // generous: lets the raw ATR multiples through
    targetPips: 200,
  };

  it("derives SL/TP from ATR with rounding", () => {
    const r = dynamicStops(params);
    expect(r.atrPips).toBe(60);
    expect(r.slPips).toBe(90); // 60 * 1.5
    expect(r.tpPips).toBe(120); // 60 * 2
  });

  it("clamps SL to pair max and TP to 1.5x target", () => {
    // Realistic XAUUSD pair caps: maxSl 40, target 25.
    const r = dynamicStops({ ...params, maxSlPips: 40, targetPips: 25, atrSlMultiplier: 3, atrTpMultiplier: 5 });
    expect(r.slPips).toBe(40); // clamped to maxSlPips
    expect(r.tpPips).toBe(37.5); // clamped to 25 * 1.5
  });

  it("floors SL at 5 and TP at 8 pips", () => {
    const r = dynamicStops({ ...params, atrSlMultiplier: 0.01, atrTpMultiplier: 0.01 });
    expect(r.slPips).toBe(5);
    expect(r.tpPips).toBe(8);
  });

  it("falls back to fixed stops when ATR unavailable", () => {
    const r = dynamicStops({ ...params, maxSlPips: 40, targetPips: 25, candles: [] });
    expect(r.atrPips).toBe(0);
    expect(r.slPips).toBe(40); // fallback = maxSlPips
    expect(r.tpPips).toBe(25); // fallback = targetPips
  });
});
