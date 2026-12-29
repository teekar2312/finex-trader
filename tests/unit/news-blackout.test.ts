import { describe, expect, it, vi } from "vitest";
import { checkNewsBlackout, newsRelevantCurrencies, symbolCurrencies } from "@/lib/news-blackout";
import { dbMock } from "../setup";

describe("symbolCurrencies", () => {
  it("splits a 6-char symbol into two currencies", () => {
    expect(symbolCurrencies("XAUUSD")).toEqual(["XAU", "USD"]);
    expect(symbolCurrencies("EURUSD")).toEqual(["EUR", "USD"]);
    expect(symbolCurrencies("gbpjpy")).toEqual(["GBP", "JPY"]);
  });

  it("returns [] for invalid lengths", () => {
    expect(symbolCurrencies("EUR")).toEqual([]);
    expect(symbolCurrencies("GOLD")).toEqual([]);
    expect(symbolCurrencies("EURUSD.m")).toEqual(["EUR", "USD"]); // suffix stripped
  });
});

describe("newsRelevantCurrencies", () => {
  it("drops XAU (gold is priced in USD)", () => {
    expect(newsRelevantCurrencies("XAUUSD")).toEqual(["USD"]);
  });

  it("keeps both currencies for forex pairs", () => {
    expect(newsRelevantCurrencies("EURUSD")).toEqual(["EUR", "USD"]);
    expect(newsRelevantCurrencies("USDJPY")).toEqual(["USD", "JPY"]);
  });
});

describe("checkNewsBlackout (db-backed)", () => {
  const now = new Date("2024-01-03T14:00:00Z");

  function seedHighImpact(time: Date, country = "USD", event = "Non-Farm Employment Change") {
    dbMock.newsEvent._seed({
      id: 1,
      externalId: "nfp-1",
      time,
      country,
      event,
      impact: "high",
      previous: "200K",
      forecast: "180K",
      actual: null,
      deviation: null,
      phase: 0,
    });
  }

  it("blocks 15 minutes before a high-impact USD release for XAUUSD", async () => {
    seedHighImpact(new Date("2024-01-03T14:15:00Z"));
    const r = await checkNewsBlackout("XAUUSD", { beforeMin: 30, afterMin: 2, now });
    expect(r.blocked).toBe(true);
    expect(r.reason).toMatch(/T-15/);
    expect(r.events).toHaveLength(1);
  });

  it("blocks inside the Phase-1 window after release", async () => {
    seedHighImpact(new Date("2024-01-03T13:59:00Z")); // 1 min ago
    const r = await checkNewsBlackout("EURUSD", { beforeMin: 30, afterMin: 2, now });
    expect(r.blocked).toBe(true);
    expect(r.reason).toMatch(/Phase 1/);
  });

  it("does not block when the event is outside the window", async () => {
    seedHighImpact(new Date("2024-01-03T15:00:00Z")); // 60 min away
    const r = await checkNewsBlackout("EURUSD", { beforeMin: 30, afterMin: 2, now });
    expect(r.blocked).toBe(false);
    expect(r.events).toHaveLength(0);
  });

  it("ignores medium/low impact events", async () => {
    dbMock.newsEvent._seed({
      id: 2,
      externalId: "med-1",
      time: new Date("2024-01-03T14:10:00Z"),
      country: "USD",
      event: "Some medium release",
      impact: "medium",
      previous: null,
      forecast: null,
      actual: null,
      deviation: null,
      phase: 0,
    });
    const r = await checkNewsBlackout("XAUUSD", { beforeMin: 30, afterMin: 2, now });
    expect(r.blocked).toBe(false);
  });

  it("ignores events for non-constituent currencies", async () => {
    seedHighImpact(new Date("2024-01-03T14:10:00Z"), "CHF");
    const r = await checkNewsBlackout("XAUUSD", { beforeMin: 30, afterMin: 2, now });
    expect(r.blocked).toBe(false);
  });

  it("JPY event blocks USDJPY but not EURUSD", async () => {
    seedHighImpact(new Date("2024-01-03T14:10:00Z"), "JPY", "BoJ Policy Rate");
    const jpy = await checkNewsBlackout("USDJPY", { beforeMin: 30, afterMin: 2, now });
    const eur = await checkNewsBlackout("EURUSD", { beforeMin: 30, afterMin: 2, now });
    expect(jpy.blocked).toBe(true);
    expect(eur.blocked).toBe(false);
  });

  it("exempt flag bypasses the blackout (news-only strategy)", async () => {
    seedHighImpact(new Date("2024-01-03T14:10:00Z"));
    const r = await checkNewsBlackout("XAUUSD", { beforeMin: 30, afterMin: 2, now, exempt: true });
    expect(r.blocked).toBe(false);
  });

  it("empty table -> graceful pass", async () => {
    const r = await checkNewsBlackout("XAUUSD", { beforeMin: 30, afterMin: 2, now });
    expect(r.blocked).toBe(false);
  });
});
