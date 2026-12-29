import { describe, expect, it } from "vitest";
import { disciplineScore, type DisciplineTrade, type NewsWindow } from "@/lib/discipline";
import type { PairConfig } from "@/types";

const pairs: PairConfig[] = [
  { symbol: "XAUUSD", display: "XAU/USD", targetPips: 25, maxSlPips: 40, pipValue: 10, digits: 2, active: true },
  { symbol: "EURUSD", display: "EUR/USD", targetPips: 15, maxSlPips: 15, pipValue: 10, digits: 5, active: true },
];

// 2024-01-03 was a Wednesday. 10:00 UTC = London session active.
const wed10 = (h: number, m = 0) => new Date(Date.UTC(2024, 0, 3, h, m, 0));

function trade(over: Partial<DisciplineTrade> = {}): DisciplineTrade {
  return {
    symbol: "XAUUSD",
    openTime: wed10(10),
    closeTime: wed10(10, 30),
    openPrice: 2050,
    sl: 2046, // 40 pips (gold, pipSize 0.1) — exactly at max
    ...over,
  };
}

describe("disciplineScore", () => {
  it("perfect trade -> score 100 when all rules pass", () => {
    const r = disciplineScore([trade()], { pairs, maxHoldMinutes: 60 });
    expect(r.tradesChecked).toBe(1);
    expect(r.score).toBe(100);
    expect(r.breakdown.length).toBeGreaterThan(0);
  });

  it("missing SL fails the SL checks", () => {
    const r = disciplineScore([trade({ sl: 0 })], { pairs, maxHoldMinutes: 60 });
    const slRow = r.breakdown.find((b) => b.label.includes("SL terpasang"));
    expect(slRow?.pass).toBe(0);
    expect(slRow?.total).toBe(1);
    expect(r.score).toBeLessThan(100);
  });

  it("oversized SL distance (beyond max + 10% tolerance) fails", () => {
    // 60 pips > 40 * 1.1 = 44
    const r = disciplineScore([trade({ sl: 2044 })], { pairs, maxHoldMinutes: 60 });
    const distRow = r.breakdown.find((b) => b.label.includes("Jarak SL"));
    expect(distRow?.pass).toBe(0);
  });

  it("SL within tolerance (+10%) passes", () => {
    // 43 pips <= 44
    const r = disciplineScore([trade({ sl: 2045.7 })], { pairs, maxHoldMinutes: 60 });
    const distRow = r.breakdown.find((b) => b.label.includes("Jarak SL"));
    expect(distRow?.pass).toBe(1);
  });

  it("overheld position fails the holding-time check", () => {
    const r = disciplineScore(
      [trade({ closeTime: wed10(12) })], // held 2h > 60 min
      { pairs, maxHoldMinutes: 60 }
    );
    const holdRow = r.breakdown.find((b) => b.label.includes("Hold time"));
    expect(holdRow?.pass).toBe(0);
  });

  it("weekend entry (Saturday) fails session adherence", () => {
    const sat = new Date(Date.UTC(2024, 0, 6, 10, 0, 0)); // Saturday
    const r = disciplineScore([trade({ openTime: sat })], { pairs, maxHoldMinutes: 60 });
    const sessRow = r.breakdown.find((b) => b.label.includes("sesi aktif"));
    expect(sessRow?.pass).toBe(0);
  });

  it("entry inside Phase-1 news window fails the news check", () => {
    const news: NewsWindow[] = [{ time: wed10(10, 0), country: "USD" }];
    const r = disciplineScore(
      [trade({ openTime: wed10(10, 1) })], // 1 min after release
      { pairs, maxHoldMinutes: 60, newsEvents: news, phase1Minutes: 2 }
    );
    const newsRow = r.breakdown.find((b) => b.label.includes("Fase 1"));
    expect(newsRow?.pass).toBe(0);
  });

  it("entry well after the news window passes", () => {
    const news: NewsWindow[] = [{ time: wed10(10, 0), country: "USD" }];
    const r = disciplineScore(
      [trade({ openTime: wed10(10, 10) })], // 10 min after release
      { pairs, maxHoldMinutes: 60, newsEvents: news, phase1Minutes: 2 }
    );
    const newsRow = r.breakdown.find((b) => b.label.includes("Fase 1"));
    expect(newsRow?.pass).toBe(1);
  });

  it("news check skipped for non-relevant currency events", () => {
    const news: NewsWindow[] = [{ time: wed10(10, 0), country: "CHF" }]; // XAUUSD -> [USD]
    const r = disciplineScore([trade()], { pairs, maxHoldMinutes: 60, newsEvents: news, phase1Minutes: 2 });
    const newsRow = r.breakdown.find((b) => b.label.includes("Fase 1"));
    expect(newsRow?.total).toBe(1);
    expect(newsRow?.pass).toBe(1);
  });

  it("aggregates scores across multiple trades", () => {
    const trades = [
      trade(), // perfect
      trade({ symbol: "EURUSD", openPrice: 1.1, sl: 0, openTime: wed10(10), closeTime: wed10(10, 20) }),
    ];
    const r = disciplineScore(trades, { pairs, maxHoldMinutes: 60 });
    expect(r.tradesChecked).toBe(2);
    const slRow = r.breakdown.find((b) => b.label.includes("SL terpasang"));
    expect(slRow?.pass).toBe(1);
    expect(slRow?.total).toBe(2);
    expect(r.score).toBeLessThan(100);
    expect(r.score).toBeGreaterThan(0);
  });
});
