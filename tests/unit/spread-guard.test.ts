import { describe, expect, it } from "vitest";
import { checkSpread, pipSizeForDigits } from "@/lib/spread-guard";

describe("pipSizeForDigits", () => {
  it("5-digit forex -> 0.0001", () => {
    expect(pipSizeForDigits(5)).toBe(0.0001);
  });
  it("3-digit JPY -> 0.01", () => {
    expect(pipSizeForDigits(3)).toBe(0.01);
  });
  it("2-digit gold -> 0.1", () => {
    expect(pipSizeForDigits(2)).toBe(0.1);
  });
});

describe("checkSpread", () => {
  const base = {
    bid: 2650.0,
    ask: 2650.35,
    digits: 2, // XAUUSD: spread $0.35 = 3.5 pips
    targetPips: 25,
  };

  it("blocks when spread exceeds % of target", () => {
    const r = checkSpread({ ...base, maxSpreadPctOfTarget: 10 }); // max 2.5 pips
    expect(r.ok).toBe(false);
    expect(r.spreadPips).toBe(3.5);
    expect(r.maxAllowedPips).toBe(2.5);
    expect(r.reason).toMatch(/Spread too wide/);
  });

  it("passes when spread within % of target", () => {
    const r = checkSpread({ ...base, maxSpreadPctOfTarget: 30 }); // max 7.5 pips
    expect(r.ok).toBe(true);
    expect(r.spreadPips).toBe(3.5);
    expect(r.maxAllowedPips).toBe(7.5);
  });

  it("applies an absolute hard cap when tighter than the % rule", () => {
    const r = checkSpread({ ...base, maxSpreadPctOfTarget: 50, maxSpreadPips: 2 });
    expect(r.ok).toBe(false);
    expect(r.maxAllowedPips).toBe(2);
  });

  it("disabled (no limits) -> always ok", () => {
    const r = checkSpread({ ...base, maxSpreadPctOfTarget: 0 });
    expect(r.ok).toBe(true);
    expect(r.maxAllowedPips).toBe(Infinity);
  });

  it("EURUSD 1 pip spread on 15 pip target with 25% cap -> blocked at 3.75 max", () => {
    const r = checkSpread({
      bid: 1.08500,
      ask: 1.08600,
      digits: 5,
      targetPips: 15,
      maxSpreadPctOfTarget: 25,
    });
    expect(r.ok).toBe(false);
    expect(r.spreadPips).toBe(10);
    expect(r.maxAllowedPips).toBe(3.8); // rounded to 1 decimal
  });

  it("inverted/zero spread -> 0 pips, ok", () => {
    const r = checkSpread({ bid: 1.1, ask: 1.1, digits: 5, targetPips: 15, maxSpreadPctOfTarget: 10 });
    expect(r.ok).toBe(true);
    expect(r.spreadPips).toBe(0);
  });
});
