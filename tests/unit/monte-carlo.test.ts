import { describe, expect, it } from "vitest";
import { monteCarlo, mulberry32 } from "@/lib/monte-carlo";

describe("mulberry32", () => {
  it("is deterministic for a given seed", () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
  });

  it("produces values in [0, 1)", () => {
    const rnd = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const v = rnd();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("different seeds produce different sequences", () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    expect(a()).not.toEqual(b());
  });
});

describe("monteCarlo", () => {
  it("dominant edge (70% win, 1:1.5 RR) -> high probProfit, low ruin", () => {
    const r = monteCarlo({
      winRate: 0.7,
      avgWinPct: 0.75, // 1.5 x 0.5% risk
      avgLossPct: 0.5,
      tradesPerSim: 100,
      simulations: 2000,
      ruinThresholdPct: -20,
      seed: 7,
    });
    expect(r.probProfitPct).toBeGreaterThan(90);
    expect(r.riskOfRuinPct).toBeLessThan(5);
    expect(r.medianReturnPct).toBeGreaterThan(0);
    expect(r.p5ReturnPct).toBeLessThanOrEqual(r.medianReturnPct);
    expect(r.medianReturnPct).toBeLessThanOrEqual(r.p95ReturnPct);
  });

  it("heavy loser (25% win, 1:2 RR) -> very high risk of ruin", () => {
    const r = monteCarlo({
      winRate: 0.25,
      avgWinPct: 0.5, // wins earn 0.5%...
      avgLossPct: 1.0, // ...but losses cost 1%: EV = 0.25*0.5 - 0.75*1 = -0.625%/trade
      tradesPerSim: 100,
      simulations: 2000,
      ruinThresholdPct: -20,
      seed: 7,
    });
    expect(r.riskOfRuinPct).toBeGreaterThan(80);
    expect(r.probProfitPct).toBeLessThan(5);
  });

  it("is reproducible with the same seed", () => {
    const p = {
      winRate: 0.55,
      avgWinPct: 0.6,
      avgLossPct: 0.5,
      tradesPerSim: 50,
      simulations: 500,
      seed: 99,
    };
    expect(monteCarlo(p)).toEqual(monteCarlo(p));
  });

  it("clamps winRate into [0,1] and sim counts into sane ranges", () => {
    const r = monteCarlo({
      winRate: 5, // out of range -> clamps to 1
      avgWinPct: 1,
      avgLossPct: 1,
      tradesPerSim: 10,
      simulations: 100, // below min 100 ok
      seed: 1,
    });
    expect(r.winRate).toBe(1);
    expect(r.simulations).toBe(100);
    expect(r.riskOfRuinPct).toBe(0);
    expect(r.probProfitPct).toBe(100);
  });

  it("reports the raw inputs back", () => {
    const r = monteCarlo({ winRate: 0.5, avgWinPct: 0.5, avgLossPct: 0.5, riskPerTradePct: 0.5, tradesPerSim: 20, simulations: 100 });
    expect(r.tradesPerSim).toBe(20);
    expect(r.riskPerTradePct).toBe(0.5);
    expect(r.avgWinPct).toBe(0.5);
    expect(r.avgLossPct).toBe(0.5);
  });
});
