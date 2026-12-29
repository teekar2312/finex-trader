import { describe, expect, it, beforeEach } from "vitest";
import { computeRiskStatus } from "@/lib/risk";
import { nextHighImpactEvent } from "@/lib/news-blackout";
import { dbMock } from "../setup";
import type { Mt5Account, Mt5Position, PairConfig } from "@/types";

const PAIRS: PairConfig[] = [
  { symbol: "XAUUSD", display: "XAU/USD", targetPips: 25, maxSlPips: 40, pipValue: 10, digits: 2, active: true },
];

function account(equity: number, balance: number): Mt5Account {
  return {
    login: 1, name: "t", server: "s", currency: "USD", leverage: 100,
    balance, equity, margin: 0, freeMargin: equity, marginLevel: null, profit: 0,
  } as Mt5Account;
}

const POS: Mt5Position[] = [];

beforeEach(() => {
  for (const k of Object.keys(dbMock) as (keyof typeof dbMock)[]) {
    (dbMock[k] as { _reset: () => void })._reset();
  }
});

describe("equity-based auto kill switch (risk.ts)", () => {
  it("triggers when live equity drops beyond the limit from day-start equity", async () => {
    // Seed the day-start equity row first (like the first call of the day would).
    const now = new Date();
    const key = now.toISOString().slice(0, 10);
    await dbMock.dailyStats.create({
      data: { date: key, startEquity: 10000, peakEquity: 10000 },
    });

    const risk = await computeRiskStatus(account(9650, 10000), POS, PAIRS, {
      riskPercent: 0.5, dailyStopPct: 2, weeklyStopPct: 5, maxLeverage: 5,
      maxMarginUsagePct: 30, maxAggregateRiskPct: 4, ddHalvePct: -5, ddMinPct: -10,
      aiMinConfidence: 65,
      equityKillEnabled: true,
      equityKillPct: 3,
    });

    expect(risk.equityVsStartPct).toBeCloseTo(-3.5, 5);
    expect(risk.equityKillTriggered).toBe(true);
    expect(risk.equityKillPct).toBe(3);
  });

  it("does not trigger above the limit", async () => {
    const now = new Date();
    const key = now.toISOString().slice(0, 10);
    await dbMock.dailyStats.create({
      data: { date: key, startEquity: 10000, peakEquity: 10000 },
    });

    const risk = await computeRiskStatus(account(9800, 10000), POS, PAIRS, {
      riskPercent: 0.5, dailyStopPct: 2, weeklyStopPct: 5, maxLeverage: 5,
      maxMarginUsagePct: 30, maxAggregateRiskPct: 4, ddHalvePct: -5, ddMinPct: -10,
      aiMinConfidence: 65,
      equityKillEnabled: true,
      equityKillPct: 3,
    });

    expect(risk.equityVsStartPct).toBeCloseTo(-2, 5);
    expect(risk.equityKillTriggered).toBe(false);
  });

  it("can be disabled entirely (equityKillEnabled: false)", async () => {
    const now = new Date();
    const key = now.toISOString().slice(0, 10);
    await dbMock.dailyStats.create({
      data: { date: key, startEquity: 10000, peakEquity: 10000 },
    });

    const risk = await computeRiskStatus(account(9000, 10000), POS, PAIRS, {
      riskPercent: 0.5, dailyStopPct: 2, weeklyStopPct: 5, maxLeverage: 5,
      maxMarginUsagePct: 30, maxAggregateRiskPct: 4, ddHalvePct: -5, ddMinPct: -10,
      aiMinConfidence: 65,
      equityKillEnabled: false,
      equityKillPct: 3,
    });

    expect(risk.equityKillTriggered).toBe(false);
    expect(risk.equityKillPct).toBe(0);
  });
});

describe("nextHighImpactEvent (news protection helper)", () => {
  it("returns the soonest high-impact event for the currencies within the window", async () => {
    const now = new Date("2026-12-29T12:00:00Z");
    await dbMock.newsEvent.create({
      data: {
        externalId: "ff-test-1",
        time: new Date("2026-12-29T12:03:00Z"),
        country: "USD",
        event: "CPI y/y",
        impact: "high",
        previous: "2.6%",
        forecast: "2.7%",
        actual: null,
      },
    });
    await dbMock.newsEvent.create({
      data: {
        externalId: "ff-test-2",
        time: new Date("2026-12-29T12:02:00Z"), // sooner
        country: "EUR",
        event: "ECB Rate",
        impact: "high",
      },
    });

    const ev = await nextHighImpactEvent(["USD"], 5, { now });
    expect(ev).not.toBeNull();
    expect(ev?.event).toBe("CPI y/y");
    expect(ev?.country).toBe("USD");
  });

  it("returns null when nothing is scheduled within the window", async () => {
    const now = new Date("2026-12-29T12:00:00Z");
    await dbMock.newsEvent.create({
      data: {
        externalId: "ff-test-later",
        time: new Date("2026-12-29T18:00:00Z"),
        country: "USD",
        event: "FOMC",
        impact: "high",
      },
    });
    const ev = await nextHighImpactEvent(["USD"], 5, { now });
    expect(ev).toBeNull();
  });

  it("ignores medium/low impact events", async () => {
    const now = new Date("2026-12-29T12:00:00Z");
    await dbMock.newsEvent.create({
      data: {
        externalId: "ff-test-med",
        time: new Date("2026-12-29T12:02:00Z"),
        country: "USD",
        event: "Crude Oil Inventories",
        impact: "medium",
      },
    });
    const ev = await nextHighImpactEvent(["USD"], 5, { now });
    expect(ev).toBeNull();
  });
});
