import { describe, expect, it } from "vitest";
import {
  positionSize,
  openRiskPct,
  effectiveLeverage,
  sizeMultiplier,
  applyLadder,
  preTradeGuard,
} from "@/lib/risk";
import type { Mt5Position, PairConfig, RiskConfig, RiskStatus } from "@/types";

const XAU: PairConfig = { symbol: "XAUUSD", display: "XAU/USD", targetPips: 25, maxSlPips: 40, pipValue: 10, digits: 2, active: true };
const EUR: PairConfig = { symbol: "EURUSD", display: "EUR/USD", targetPips: 12, maxSlPips: 15, pipValue: 10, digits: 5, active: true };
const JPY: PairConfig = { symbol: "USDJPY", display: "USD/JPY", targetPips: 18, maxSlPips: 15, pipValue: 9.1, digits: 3, active: true };

function baseRisk(): RiskStatus {
  return {
    equity: 10000,
    balance: 10000,
    dailyPnl: 0,
    dailyPnlPct: 0,
    weeklyPnl: 0,
    weeklyPnlPct: 0,
    openRiskPct: 0,
    leverageUsed: 1,
    maxLeverage: 5,
    marginUsagePct: 10,
    maxMarginUsagePct: 30,
    maxAggregateRiskPct: 4,
    dailyStopPct: 2,
    weeklyStopPct: 5,
    ddHalvePct: -5,
    ddMinPct: -10,
    dailyBlocked: false,
    weeklyBlocked: false,
    drawdownFromPeakPct: 0,
    sizeMultiplier: 1,
    riskPercent: 0.5,
    peakEquity: 10000,
    equityVsStartPct: 0,
    equityKillTriggered: false,
    equityKillPct: 3,
  };
}

function baseCfg(): RiskConfig {
  return {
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
}

describe("positionSize", () => {
  it("equity=10000, risk=0.5%, stopPips=40, pipValue=10 -> 0.13", () => {
    // 10000 * 0.005 / (40 * 10) = 50/400 = 0.125 -> round to 0.13 (0.125*100=12.5 -> round=13 -> 0.13)
    expect(positionSize(10000, 0.5, 40, 10)).toBe(0.13);
  });

  it("returns 0 when stopPips is 0", () => {
    expect(positionSize(10000, 0.5, 0, 10)).toBe(0);
  });

  it("returns 0 when stopPips is negative", () => {
    expect(positionSize(10000, 0.5, -10, 10)).toBe(0);
  });

  it("returns 0 when equity is 0", () => {
    expect(positionSize(0, 0.5, 40, 10)).toBe(0);
  });

  it("returns 0 when equity is negative", () => {
    expect(positionSize(-500, 0.5, 40, 10)).toBe(0);
  });

  it("returns 0 when pipValuePerLot is 0", () => {
    expect(positionSize(10000, 0.5, 40, 0)).toBe(0);
  });

  it("enforces minimum 0.01 lot", () => {
    // equity=100, risk=0.1%, stop=40, pipValue=10 -> 0.00025 -> max(0.01, 0) = 0.01
    expect(positionSize(100, 0.1, 40, 10)).toBe(0.01);
  });

  it("computes reasonable size for a typical swing trade", () => {
    // equity=5000, risk=1%, stopPips=50, pipValue=10 -> 50 / 500 = 0.1
    expect(positionSize(5000, 1, 50, 10)).toBe(0.1);
  });
});

describe("openRiskPct", () => {
  it("1 XAUUSD BUY 0.10 lots, entry 2345.5 SL 2341.5 (4.0 price = 40 pips @0.1/pip), equity 10050 -> ~0.40%", () => {
    const positions: Mt5Position[] = [
      {
        ticket: 1,
        symbol: "XAUUSD",
        type: "BUY",
        volume: 0.1,
        openPrice: 2345.5,
        sl: 2341.5,
        tp: 2370,
        profit: 0,
        openTime: new Date(),
        swap: 0,
        comment: "",
      },
    ];
    const pct = openRiskPct(positions, [XAU], 10050);
    // stop distance = 4.0, pipSize for digits=2 is 0.1 -> stopPips = 40
    // risk amount = 40 * 10 * 0.10 = 40 -> /10050 * 100 = 0.398%
    expect(pct).toBeCloseTo(0.398, 1);
  });

  it("returns 0 with no positions", () => {
    expect(openRiskPct([], [XAU], 10000)).toBe(0);
  });

  it("returns 0 when equity is 0", () => {
    const positions: Mt5Position[] = [
      { ticket: 1, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2345.5, sl: 2341.5, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(openRiskPct(positions, [XAU], 0)).toBe(0);
  });

  it("falls back to openPrice when sl is missing (zero risk)", () => {
    const positions: Mt5Position[] = [
      { ticket: 2, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2345.5, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(openRiskPct(positions, [XAU], 10000)).toBe(0);
  });

  it("uses 0.01 pipSize for JPY (digits=3)", () => {
    // USDJPY entry 150.00 SL 149.90 -> stop distance = 0.10 / 0.01 = 10 pips
    // risk amount = 10 * 9.1 * 0.10 = 9.1 -> /10000 * 100 = 0.091%
    const positions: Mt5Position[] = [
      { ticket: 3, symbol: "USDJPY", type: "BUY", volume: 0.1, openPrice: 150.0, sl: 149.9, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(openRiskPct(positions, [JPY], 10000)).toBeCloseTo(0.091, 2);
  });

  it("uses 0.0001 pipSize for forex majors (digits=5)", () => {
    // EURUSD entry 1.08500 SL 1.08400 -> distance = 0.00100 / 0.0001 = 10 pips
    // risk amount = 10 * 10 * 0.10 = 10 -> /10000 * 100 = 0.10%
    const positions: Mt5Position[] = [
      { ticket: 4, symbol: "EURUSD", type: "BUY", volume: 0.1, openPrice: 1.085, sl: 1.084, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(openRiskPct(positions, [EUR], 10000)).toBeCloseTo(0.1, 3);
  });
});

describe("effectiveLeverage", () => {
  it("1 XAUUSD 0.10 lots at 2345.5 -> notional 23455 / equity 10050 -> ~2.33x", () => {
    const positions: Mt5Position[] = [
      { ticket: 1, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2345.5, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(effectiveLeverage(positions, [XAU], 10050)).toBeCloseTo(2.33, 1);
  });

  it("EURUSD 0.10 lots at 1.085 -> notional 10850 / equity 10050 -> ~1.08x", () => {
    const positions: Mt5Position[] = [
      { ticket: 2, symbol: "EURUSD", type: "BUY", volume: 0.1, openPrice: 1.085, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(effectiveLeverage(positions, [EUR], 10050)).toBeCloseTo(1.08, 1);
  });

  it("returns 0 for empty positions", () => {
    expect(effectiveLeverage([], [XAU], 10000)).toBe(0);
  });

  it("returns 0 when equity is 0", () => {
    const positions: Mt5Position[] = [
      { ticket: 3, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2345.5, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(effectiveLeverage(positions, [XAU], 0)).toBe(0);
  });

  it("uses contractSize 100000 for non-XAU pairs", () => {
    // EURUSD 1.0 lot at 1.1 -> notional = 1.1 * 1.0 * 100000 = 110000 / equity 10000 = 11x
    const positions: Mt5Position[] = [
      { ticket: 4, symbol: "EURUSD", type: "BUY", volume: 1.0, openPrice: 1.1, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    expect(effectiveLeverage(positions, [EUR], 10000)).toBeCloseTo(11, 0);
  });

  it("sums notionals across positions", () => {
    const positions: Mt5Position[] = [
      { ticket: 5, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2345.5, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
      { ticket: 6, symbol: "EURUSD", type: "BUY", volume: 0.1, openPrice: 1.085, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    // 23455 + 10850 = 34305 / 10050 = ~3.41x
    expect(effectiveLeverage(positions, [XAU, EUR], 10050)).toBeCloseTo(3.41, 1);
  });
});

describe("sizeMultiplier (drawdown ladder)", () => {
  const cfg = baseCfg(); // ddHalvePct=-5, ddMinPct=-10

  it("returns 1 when drawdown is 0 (no drawdown)", () => {
    expect(sizeMultiplier(0, cfg)).toBe(1);
  });

  it("returns 1 when drawdown is -3% (above halve threshold)", () => {
    expect(sizeMultiplier(-3, cfg)).toBe(1);
  });

  it("returns 0.5 when drawdown is exactly -5% (halve threshold)", () => {
    expect(sizeMultiplier(-5, cfg)).toBe(0.5);
  });

  it("returns 0.5 when drawdown is -7% (between halve and min)", () => {
    expect(sizeMultiplier(-7, cfg)).toBe(0.5);
  });

  it("returns 0.25 when drawdown is exactly -10% (min threshold)", () => {
    expect(sizeMultiplier(-10, cfg)).toBe(0.25);
  });

  it("returns 0.25 when drawdown is -15% (deep drawdown)", () => {
    expect(sizeMultiplier(-15, cfg)).toBe(0.25);
  });
});

describe("applyLadder", () => {
  it("lots=0.10, mult=0.5 -> 0.05", () => {
    expect(applyLadder(0.1, 0.5)).toBe(0.05);
  });

  it("lots=0.10, mult=0.25 -> 0.03 (rounded from 0.025)", () => {
    // 0.025 * 100 = 2.5 -> Math.round = 3 -> 0.03
    expect(applyLadder(0.1, 0.25)).toBe(0.03);
  });

  it("lots=0.10, mult=1.0 -> 0.10", () => {
    expect(applyLadder(0.1, 1.0)).toBe(0.1);
  });

  it("enforces minimum 0.01 even when result rounds to 0", () => {
    expect(applyLadder(0.01, 0.1)).toBe(0.01);
  });

  it("handles zero lots -> min 0.01", () => {
    expect(applyLadder(0, 1)).toBe(0.01);
  });
});

describe("preTradeGuard", () => {
  it("rejects when dailyBlocked=true", () => {
    const risk = { ...baseRisk(), dailyBlocked: true };
    const r = preTradeGuard(risk, baseCfg(), 0.1, 40, 10);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Daily stop/);
  });

  it("rejects when weeklyBlocked=true", () => {
    const risk = { ...baseRisk(), weeklyBlocked: true };
    const r = preTradeGuard(risk, baseCfg(), 0.1, 40, 10);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Weekly stop/);
  });

  it("rejects when aggregate risk would exceed limit", () => {
    // openRiskPct=3.5%, new trade would add 1% -> 4.5% > 4% limit
    const risk = { ...baseRisk(), openRiskPct: 3.5 };
    // new risk = 40 * 10 * 0.1 / 10000 * 100 = 0.4%. 3.5 + 0.4 = 3.9 < 4 -> ok.
    let r = preTradeGuard(risk, baseCfg(), 0.1, 40, 10);
    expect(r.ok).toBe(true);
    // Bump to 0.5 lots: new risk = 2% -> 3.5 + 2 = 5.5 > 4 -> reject
    r = preTradeGuard(risk, baseCfg(), 0.5, 40, 10);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Aggregate open risk/);
  });

  it("rejects when leverage exceeds max", () => {
    const risk = { ...baseRisk(), leverageUsed: 6 };
    const r = preTradeGuard(risk, baseCfg(), 0.1, 40, 10);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Effective leverage/);
  });

  it("rejects when margin usage exceeds max", () => {
    const risk = { ...baseRisk(), marginUsagePct: 40 };
    const r = preTradeGuard(risk, baseCfg(), 0.1, 40, 10);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Margin usage/);
  });

  it("returns ok=true with warning=null when all clear and no correlation ctx", () => {
    const r = preTradeGuard(baseRisk(), baseCfg(), 0.1, 40, 10);
    expect(r.ok).toBe(true);
    expect(r.reason).toBeNull();
    expect(r.warning).toBeNull();
  });

  it("returns ok=true with warning string when correlation ctx triggers warning", () => {
    const existing: Mt5Position[] = [
      { ticket: 1, symbol: "EURUSD", type: "BUY", volume: 0.1, openPrice: 1.085, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    const r = preTradeGuard(baseRisk(), baseCfg(), 0.1, 40, 10, {
      positions: existing,
      pairs: [EUR],
      newSymbol: "GBPUSD",
      newSide: "BUY",
    });
    // EUR/GBP correlation is 0.85, both BUY -> sameBias -> warning
    expect(r.ok).toBe(true);
    expect(r.warning).toMatch(/correlation/);
  });

  it("returns ok=true with warning=null when correlation ctx does not trigger", () => {
    const existing: Mt5Position[] = [
      { ticket: 1, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2345, sl: 0, tp: 0, profit: 0, openTime: new Date(), swap: 0, comment: "" },
    ];
    const r = preTradeGuard(baseRisk(), baseCfg(), 0.1, 40, 10, {
      positions: existing,
      pairs: [XAU],
      newSymbol: "EURUSD",
      newSide: "SELL",
    });
    expect(r.ok).toBe(true);
    expect(r.warning).toBeNull();
  });
});
