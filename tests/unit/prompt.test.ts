import { describe, expect, it } from "vitest";
import { buildPrompt, parseAiResponse, STRATEGY_RULES } from "@/lib/ai/prompt";
import type { Candle, NewsEvent, RiskStatus, SessionState } from "@/types";

function makeRisk(): RiskStatus {
  return {
    equity: 10000,
    balance: 10000,
    dailyPnl: 0,
    dailyPnlPct: 0,
    weeklyPnl: 0,
    weeklyPnlPct: 0,
    openRiskPct: 0.5,
    leverageUsed: 1.5,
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
    drawdownFromPeakPct: -1.5,
    sizeMultiplier: 1,
    riskPercent: 0.5,
    peakEquity: 10100,
    equityVsStartPct: 0,
    equityKillTriggered: false,
    equityKillPct: 3,
  };
}

function makeSession(): SessionState {
  return {
    nowUtc: new Date("2024-06-03T10:00:00Z"),
    nowJakarta: new Date("2024-06-03T17:00:00+07:00"),
    utcHour: 10,
    isWeekend: false,
    activeSessions: [{ id: "london", name: "London", region: "Europe", startUtc: 8, endUtc: 17, color: "#16a34a" }],
    overlaps: [],
    tradingAllowed: true,
    blockReason: null,
    nextSession: null,
  };
}

function makeCandle(time: number, c: number): Candle {
  return { time, open: c, high: c, low: c, close: c, volume: 100 };
}

describe("STRATEGY_RULES", () => {
  it("defines rules for all 4 strategies", () => {
    expect(Object.keys(STRATEGY_RULES).sort()).toEqual(
      ["breakout15", "fade-spike", "news-only", "trend-follow"]
    );
  });

  it("breakout15 rule mentions '15-min' and 'Breakout'", () => {
    expect(STRATEGY_RULES["breakout15"]).toMatch(/15-min/i);
    expect(STRATEGY_RULES["breakout15"]).toMatch(/Breakout/i);
  });

  it("fade-spike rule mentions RSI > 70 / < 30", () => {
    expect(STRATEGY_RULES["fade-spike"]).toMatch(/70/);
    expect(STRATEGY_RULES["fade-spike"]).toMatch(/30/);
  });

  it("trend-follow rule mentions EMA 9/21 crossover", () => {
    expect(STRATEGY_RULES["trend-follow"]).toMatch(/EMA 9\/21/i);
  });

  it("news-only rule mentions Tiga Angka Emas", () => {
    expect(STRATEGY_RULES["news-only"]).toMatch(/Tiga Angka Emas/i);
  });
});

describe("buildPrompt", () => {
  it("includes strategy rules, market data, and risk budget", () => {
    const ctx = {
      symbol: "XAUUSD",
      display: "XAU/USD",
      currentPrice: 2345.5,
      candlesM1: [makeCandle(1, 2345)],
      candlesM5: [makeCandle(2, 2345)],
      candlesM15: [makeCandle(3, 2345)],
      session: makeSession(),
      risk: makeRisk(),
      news: [],
      strategy: "breakout15" as const,
      riskPercent: 0.5,
      maxSlPips: 40,
      targetPips: 25,
      pipValue: 10,
      equity: 10000,
    };
    const p = buildPrompt(ctx);
    expect(typeof p).toBe("string");
    expect(p.length).toBeGreaterThan(200);
    // Strategy rules text included
    expect(p).toMatch(/Strategi B - 15-min Breakout/i);
    // Market data: symbol + price
    expect(p).toMatch(/XAUUSD/);
    expect(p).toMatch(/2345/);
    // Risk budget
    expect(p).toMatch(/Equity/);
    expect(p).toMatch(/Open risk/);
    expect(p).toMatch(/Leverage/);
    // Position sizing formula
    expect(p).toMatch(/Lots =/);
  });

  it("includes news block when news events exist", () => {
    const news: NewsEvent[] = [
      {
        externalId: "n1",
        time: new Date("2024-06-03T09:55:00Z"),
        country: "USD",
        event: "CPI m/m",
        impact: "high",
        previous: "3.0",
        forecast: "3.1",
        actual: "3.5",
      },
    ];
    const ctx = {
      symbol: "XAUUSD",
      display: "XAU/USD",
      currentPrice: 2345.5,
      candlesM1: [],
      candlesM5: [],
      candlesM15: [],
      session: makeSession(),
      risk: makeRisk(),
      news,
      strategy: "news-only" as const,
      riskPercent: 0.5,
      maxSlPips: 40,
      targetPips: 25,
      pipValue: 10,
      equity: 10000,
    };
    const p = buildPrompt(ctx);
    expect(p).toMatch(/CPI/);
    expect(p).toMatch(/3.5/);
    expect(p).toMatch(/3.1/);
  });

  it("shows 'No high-impact USD news' when news array is empty", () => {
    const ctx = {
      symbol: "XAUUSD",
      display: "XAU/USD",
      currentPrice: 2345.5,
      candlesM1: [],
      candlesM5: [],
      candlesM15: [],
      session: makeSession(),
      risk: makeRisk(),
      news: [],
      strategy: "breakout15" as const,
      riskPercent: 0.5,
      maxSlPips: 40,
      targetPips: 25,
      pipValue: 10,
      equity: 10000,
    };
    const p = buildPrompt(ctx);
    expect(p).toMatch(/No high-impact USD news/);
  });

  it("mentions trading not allowed when session.tradingAllowed=false", () => {
    const session = makeSession();
    session.tradingAllowed = false;
    session.blockReason = "Outside active trading session";
    const ctx = {
      symbol: "XAUUSD",
      display: "XAU/USD",
      currentPrice: 2345.5,
      candlesM1: [],
      candlesM5: [],
      candlesM15: [],
      session,
      risk: makeRisk(),
      news: [],
      strategy: "breakout15" as const,
      riskPercent: 0.5,
      maxSlPips: 40,
      targetPips: 25,
      pipValue: 10,
      equity: 10000,
    };
    const p = buildPrompt(ctx);
    expect(p).toMatch(/Trading allowed: NO/);
  });
});

describe("parseAiResponse", () => {
  it("parses valid JSON", () => {
    const raw = '{"action":"BUY","confidence":75,"entry":2345.5}';
    const r = parseAiResponse(raw);
    expect(r).not.toBeNull();
    expect(r!.action).toBe("BUY");
    expect(r!.confidence).toBe(75);
  });

  it("extracts JSON from markdown wrapper ```json{...}```", () => {
    const raw = '```json\n{"action":"SELL","confidence":60}\n```';
    const r = parseAiResponse(raw);
    expect(r).not.toBeNull();
    expect(r!.action).toBe("SELL");
  });

  it("extracts JSON from plain markdown wrapper ```{...}```", () => {
    const raw = '```\n{"action":"HOLD","confidence":10}\n```';
    const r = parseAiResponse(raw);
    expect(r).not.toBeNull();
    expect(r!.action).toBe("HOLD");
  });

  it("extracts JSON when surrounded by prose", () => {
    const raw = 'Here is my analysis:\n{"action":"BUY","entry":1.085}\nLet me know.';
    const r = parseAiResponse(raw);
    expect(r).not.toBeNull();
    expect(r!.action).toBe("BUY");
  });

  it("returns null when there is no JSON", () => {
    expect(parseAiResponse("no json here")).toBeNull();
  });

  it("returns null for malformed JSON", () => {
    expect(parseAiResponse("{not valid json}")).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(parseAiResponse("")).toBeNull();
  });

  it("returns null when there is no closing brace", () => {
    expect(parseAiResponse("{action:BUY")).toBeNull();
  });

  it("returns null when there is no opening brace", () => {
    expect(parseAiResponse("action:BUY}")).toBeNull();
  });

  it("parses nested JSON objects", () => {
    const raw = '{"action":"BUY","meta":{"sl":40,"tp":25}}';
    const r = parseAiResponse(raw);
    expect(r).not.toBeNull();
    expect(r!.meta).toEqual({ sl: 40, tp: 25 });
  });
});
