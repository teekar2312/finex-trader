import { describe, expect, it, beforeEach, vi } from "vitest";
import { reconcilePositions } from "@/lib/reconciliation";
import { checkStrategyCooldown } from "@/lib/strategy-guard";
import { dbMock } from "../setup";

// Bridge mock: position 100 is LIVE, position 200 was closed broker-side
// (SL hit) — the deal history proves it.
vi.mock("@/lib/mt5-client", () => ({
  getPositions: vi.fn(async () => ({
    ok: true,
    reachable: true,
    data: [
      { ticket: 100, symbol: "XAUUSD", type: "BUY", volume: 0.1, openPrice: 2340, sl: 2336, tp: 2345, profit: 5, openTime: new Date(), swap: 0, comment: "" },
    ],
  })),
  getDeals: vi.fn(async () => ({
    ok: true,
    reachable: true,
    data: [
      {
        ticket: 9001,
        positionTicket: 200,
        symbol: "EURUSD",
        type: "SELL",
        volume: 0.1,
        price: 1.0750,
        profit: -25,
        commission: 0.5,
        swap: 0,
        time: Math.floor(Date.now() / 1000) - 60,
        reason: "SL",
        comment: "",
      },
    ],
  })),
  closePosition: vi.fn(),
  MAGIC_NUMBER: 88421,
}));

beforeEach(() => {
  for (const k of Object.keys(dbMock) as (keyof typeof dbMock)[]) {
    (dbMock[k] as { _reset: () => void })._reset();
  }
});

describe("reconcilePositions", () => {
  it("closes stale OPEN rows with the real broker deal (price/profit/reason)", async () => {
    await dbMock.trade.create({
      data: {
        ticket: 100,
        symbol: "XAUUSD",
        type: "BUY",
        lots: 0.1,
        openPrice: 2340,
        sl: 2336,
        tp: 2345,
        openTime: new Date(),
        status: "OPEN",
      },
    });
    await dbMock.trade.create({
      data: {
        ticket: 200,
        symbol: "EURUSD",
        type: "SELL",
        lots: 0.1,
        openPrice: 1.0780,
        sl: 1.0750,
        tp: 1.0700,
        openTime: new Date(Date.now() - 3600_000),
        status: "OPEN",
      },
    });

    const summary = await reconcilePositions();

    // Ticket 200 is gone from the broker -> must be reconciled via the deal.
    expect(summary.checked).toBe(2);
    expect(summary.closed).toBe(1);
    expect(summary.details[0].ticket).toBe(200);
    expect(summary.details[0].exitReason).toBe("SL");
    expect(summary.details[0].profit).toBeCloseTo(-24.5, 5); // profit + commission
    expect(summary.details[0].source).toBe("deal");

    const row = (await dbMock.trade.findUnique({ where: { ticket: 200 } })) as {
      status: string;
      profit: number;
      exitReason: string;
    };
    expect(row.status).toBe("CLOSED");
    expect(row.exitReason).toBe("SL");
    expect(row.profit).toBeCloseTo(-24.5, 5);
  });

  it("keeps OPEN rows whose positions are still live at the broker", async () => {
    await dbMock.trade.create({
      data: {
        ticket: 100,
        symbol: "XAUUSD",
        type: "BUY",
        lots: 0.1,
        openPrice: 2340,
        sl: 2336,
        tp: 2345,
        openTime: new Date(),
        status: "OPEN",
      },
    });
    const summary = await reconcilePositions();
    expect(summary.closed).toBe(0);
    const row = (await dbMock.trade.findUnique({ where: { ticket: 100 } })) as { status: string };
    expect(row.status).toBe("OPEN");
  });

  it("marks rows missing from deal history as RECONCILED with zero profit", async () => {
    await dbMock.trade.create({
      data: {
        ticket: 999, // not at the broker, not in deals
        symbol: "GBPUSD",
        type: "BUY",
        lots: 0.1,
        openPrice: 1.27,
        sl: 1.265,
        tp: 1.28,
        openTime: new Date(Date.now() - 7200_000),
        status: "OPEN",
      },
    });
    const summary = await reconcilePositions();
    expect(summary.closed).toBe(1);
    expect(summary.missingHistory).toBe(1);
    expect(summary.details[0].source).toBe("missing");
    expect(summary.details[0].exitReason).toBe("RECONCILED");
  });
});

describe("checkStrategyCooldown", () => {
  it("blocks a strategy after N consecutive losses today", async () => {
    const now = new Date();
    // Close times within the last 10-30 MINUTES so they always land today
    // (a test running shortly after UTC midnight would otherwise push the
    // oldest trade into yesterday and break the dayStart filter).
    for (let i = 0; i < 3; i++) {
      await dbMock.trade.create({
        data: {
          ticket: 5000 + i,
          symbol: "XAUUSD",
          type: "BUY",
          lots: 0.1,
          openPrice: 2340,
          sl: 2336,
          tp: 2345,
          openTime: new Date(now.getTime() - (35 - i) * 60_000),
          closeTime: new Date(now.getTime() - (30 - i) * 60_000),
          profit: -10 - i,
          status: "CLOSED",
          strategy: "breakout-15",
        },
      });
    }
    const r = await checkStrategyCooldown("breakout-15", 3, { now });
    expect(r.blocked).toBe(true);
    expect(r.consecutiveLosses).toBe(3);
    expect(r.reason).toContain("breakout-15");
  });

  it("does NOT block when the latest trade was a win", async () => {
    const now = new Date();
    const mk = (ticket: number, profit: number, hoursAgo: number) =>
      dbMock.trade.create({
        data: {
          ticket,
          symbol: "XAUUSD",
          type: "BUY",
          lots: 0.1,
          openPrice: 2340,
          sl: 2336,
          tp: 2345,
          openTime: new Date(now.getTime() - (hoursAgo + 1) * 3600_000),
          closeTime: new Date(now.getTime() - hoursAgo * 3600_000),
          profit,
          status: "CLOSED",
          strategy: "trend-follow",
        },
      });
    await mk(6000, -10, 3);
    await mk(6001, -10, 2);
    await mk(6002, +25, 1); // most recent = win -> streak broken
    const r = await checkStrategyCooldown("trend-follow", 3, { now });
    expect(r.blocked).toBe(false);
  });

  it("never blocks manual orders (no strategy tag)", async () => {
    const r = await checkStrategyCooldown(null, 3);
    expect(r.blocked).toBe(false);
  });

  it("does not count yesterday's losses", async () => {
    const now = new Date();
    await dbMock.trade.create({
      data: {
        ticket: 7000,
        symbol: "XAUUSD",
        type: "BUY",
        lots: 0.1,
        openPrice: 2340,
        sl: 2336,
        tp: 2345,
        openTime: new Date(now.getTime() - 30 * 3600_000),
        closeTime: new Date(now.getTime() - 29 * 3600_000), // yesterday
        profit: -10,
        status: "CLOSED",
        strategy: "fade-spike",
      },
    });
    const r = await checkStrategyCooldown("fade-spike", 1, { now });
    expect(r.blocked).toBe(false);
  });
});
