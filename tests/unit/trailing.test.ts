import { describe, expect, it } from "vitest";
import { applyTrailingStop } from "@/lib/trailing";
import type { Mt5Position, Mt5Tick, PairConfig } from "@/types";

function makePair(overrides: Partial<PairConfig> = {}): PairConfig {
  return {
    symbol: "XAUUSD",
    display: "XAU/USD",
    targetPips: 25,
    maxSlPips: 40,
    pipValue: 10,
    digits: 2,
    active: true,
    trailingStopPips: 10,
    trailingActivationPips: 15,
    ...overrides,
  };
}

function buyPos(openPrice: number, sl: number): Mt5Position {
  return {
    ticket: 1,
    symbol: "XAUUSD",
    type: "BUY",
    volume: 0.1,
    openPrice,
    sl,
    tp: 0,
    profit: 0,
    openTime: new Date(),
    swap: 0,
    comment: "",
  };
}

function sellPos(openPrice: number, sl: number): Mt5Position {
  return { ...buyPos(openPrice, sl), type: "SELL", ticket: 2 };
}

function tick(bid: number, ask: number): Mt5Tick {
  return {
    symbol: "XAUUSD",
    bid,
    ask,
    last: bid,
    time: new Date(),
  };
}

describe("applyTrailingStop - BUY", () => {
  it("trails when profit >= activation and new SL > current SL", () => {
    // openPrice=2340, current SL=2345, bid=2370 -> profitPips = (2370-2340)/0.1 = 300 pips.
    // activation=15, trailing=10 -> newSL = 2370 - 10*0.1 = 2369. > currentSL 2345 -> modify.
    const pos = buyPos(2340, 2345);
    const r = applyTrailingStop(pos, tick(2370, 2370.1), makePair());
    expect(r.shouldModify).toBe(true);
    expect(r.newSl).toBeCloseTo(2369, 1);
    expect(r.profitPips).toBeCloseTo(300, 0);
  });

  it("does NOT trail when profit < activation threshold", () => {
    // openPrice=2340, bid=2341 -> profitPips = 10. activation=15 -> below.
    const pos = buyPos(2340, 0);
    const r = applyTrailingStop(pos, tick(2341, 2341.1), makePair());
    expect(r.shouldModify).toBe(false);
    expect(r.reason).toMatch(/activation/);
  });

  it("does NOT trail when new SL <= current SL (ratchet)", () => {
    // openPrice=2340, current SL=2380 (already very tight), bid=2385 -> profitPips=450.
    // newSL = 2385 - 10*0.1 = 2384. <= currentSL 2380? No, 2384 > 2380 -> would modify.
    // Use current SL high enough that newSL <= currentSL.
    const pos = buyPos(2340, 2390);
    const r = applyTrailingStop(pos, tick(2385, 2385.1), makePair());
    // newSL = 2384, currentSL = 2390 -> newSL <= currentSL -> no modify.
    expect(r.shouldModify).toBe(false);
    expect(r.reason).toMatch(/ratchet/);
  });
});

describe("applyTrailingStop - SELL", () => {
  it("trails when profit >= activation and new SL < current SL", () => {
    // openPrice=2370, current SL=2350, ask=2340 -> profitPips = (2370-2340)/0.1 = 300.
    // newSL = 2340 + 10*0.1 = 2341. < currentSL 2350 -> modify.
    const pos = sellPos(2370, 2350);
    const r = applyTrailingStop(pos, tick(2339.9, 2340), makePair());
    expect(r.shouldModify).toBe(true);
    expect(r.newSl).toBeCloseTo(2341, 1);
  });

  it("does NOT trail when profit < activation", () => {
    const pos = sellPos(2370, 0);
    const r = applyTrailingStop(pos, tick(2369.9, 2370), makePair());
    // profitPips = (2370 - 2370) / 0.1 = 0 < 15 -> no modify.
    expect(r.shouldModify).toBe(false);
    expect(r.reason).toMatch(/activation/);
  });

  it("does NOT trail when new SL >= current SL (ratchet)", () => {
    // openPrice=2370, current SL=2340 (already tight), ask=2345 -> profitPips=250.
    // newSL = 2345 + 10*0.1 = 2346. currentSL=2340. newSL (2346) >= currentSL (2340) -> no modify.
    const pos = sellPos(2370, 2340);
    const r = applyTrailingStop(pos, tick(2344.9, 2345), makePair());
    expect(r.shouldModify).toBe(false);
    expect(r.reason).toMatch(/ratchet/);
  });

  it("trails for SELL when current SL is 0 (no prior SL)", () => {
    // current SL=0, ask=2340, profitPips=(2370-2340)/0.1=300 >= 15.
    // newSL = 2340 + 1.0 = 2341. The ratchet check: currentSl > 0 && newSl >= currentSl.
    // currentSl=0 -> skip ratchet -> modify.
    const pos = sellPos(2370, 0);
    const r = applyTrailingStop(pos, tick(2339.9, 2340), makePair());
    expect(r.shouldModify).toBe(true);
  });
});

describe("applyTrailingStop - configuration", () => {
  it("does NOT trail when trailingPips=0 (not configured)", () => {
    const pos = buyPos(2340, 0);
    const r = applyTrailingStop(pos, tick(2380, 2380), makePair({ trailingStopPips: 0 }));
    expect(r.shouldModify).toBe(false);
    expect(r.reason).toMatch(/not configured/);
  });

  it("does NOT trail when activationPips=0 (not configured)", () => {
    const pos = buyPos(2340, 0);
    const r = applyTrailingStop(pos, tick(2380, 2380), makePair({ trailingActivationPips: 0 }));
    expect(r.shouldModify).toBe(false);
    expect(r.reason).toMatch(/not configured/);
  });

  it("does NOT trail when both trailingPips and activationPips are undefined", () => {
    const pos = buyPos(2340, 0);
    const pair = makePair();
    delete pair.trailingStopPips;
    delete pair.trailingActivationPips;
    const r = applyTrailingStop(pos, tick(2380, 2380), pair);
    expect(r.shouldModify).toBe(false);
  });
});

describe("applyTrailingStop - pip size per digits", () => {
  it("uses 0.0001 pip size for forex majors (digits=5)", () => {
    // EURUSD openPrice=1.08500, bid=1.08700 -> profitPips = 0.002 / 0.0001 = 20 pips.
    // activation=15, trailing=10 -> newSL = 1.08700 - 10*0.0001 = 1.08600.
    const pos = buyPos(1.085, 1.084);
    const pair = makePair({
      symbol: "EURUSD",
      digits: 5,
      trailingStopPips: 10,
      trailingActivationPips: 15,
    });
    const r = applyTrailingStop(pos, tick(1.087, 1.0871), pair);
    expect(r.shouldModify).toBe(true);
    expect(r.newSl).toBeCloseTo(1.086, 5);
  });

  it("uses 0.01 pip size for JPY pairs (digits=3)", () => {
    // USDJPY openPrice=150.00, bid=150.50 -> profitPips = 0.50 / 0.01 = 50.
    const pos = buyPos(150.0, 149.5);
    const pair = makePair({
      symbol: "USDJPY",
      digits: 3,
      trailingStopPips: 10,
      trailingActivationPips: 15,
    });
    const r = applyTrailingStop(pos, tick(150.5, 150.51), pair);
    expect(r.shouldModify).toBe(true);
    // newSL = 150.5 - 10*0.01 = 150.40
    expect(r.newSl).toBeCloseTo(150.4, 2);
  });
});
