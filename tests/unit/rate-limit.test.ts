import { describe, expect, it, beforeEach, vi } from "vitest";
import { checkRateLimit, cleanOldRateLimits } from "@/lib/rate-limit";
import { dbMock } from "../setup";

beforeEach(() => {
  (dbMock.rateLimit as any)._reset();
});

describe("checkRateLimit", () => {
  it("allows the first request under the limit", async () => {
    const ok = await checkRateLimit("order:global", 10);
    expect(ok).toBe(true);
    expect((dbMock.rateLimit as any)._rows()).toHaveLength(1);
  });

  it("allows up to maxPerMinute requests", async () => {
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit("order:global", 5)).toBe(true);
    }
    // The 6th should be blocked.
    expect(await checkRateLimit("order:global", 5)).toBe(false);
  });

  it("blocks the request when the limit is reached", async () => {
    for (let i = 0; i < 3; i++) {
      await checkRateLimit("order:XAUUSD", 3);
    }
    expect(await checkRateLimit("order:XAUUSD", 3)).toBe(false);
  });

  it("different keys are independent", async () => {
    for (let i = 0; i < 5; i++) {
      await checkRateLimit("order:XAUUSD", 5);
    }
    // XAUUSD is at limit, but EURUSD is fresh.
    expect(await checkRateLimit("order:XAUUSD", 5)).toBe(false);
    expect(await checkRateLimit("order:EURUSD", 5)).toBe(true);
  });

  it("counts only rows within the last 60 seconds (sliding window)", async () => {
    // Seed 5 rows with timestamps from 5 minutes ago — they should NOT count.
    const oldTime = new Date(Date.now() - 5 * 60 * 1000);
    for (let i = 0; i < 5; i++) {
      (dbMock.rateLimit as any)._seed({
        id: i + 1,
        key: "order:global",
        timestamp: oldTime,
      });
    }
    // A fresh request should succeed because old rows are outside the window.
    const ok = await checkRateLimit("order:global", 5);
    expect(ok).toBe(true);
  });

  it("returns true on DB error (never block trading because of a DB issue)", async () => {
    const original = dbMock.rateLimit.count;
    (dbMock.rateLimit as any).count = async () => {
      throw new Error("db unavailable");
    };
    const ok = await checkRateLimit("order:global", 10);
    expect(ok).toBe(true);
    (dbMock.rateLimit as any).count = original;
  });
});

describe("cleanOldRateLimits", () => {
  it("deletes rows older than 5 minutes", async () => {
    const oldTime = new Date(Date.now() - 10 * 60 * 1000);
    const freshTime = new Date();
    (dbMock.rateLimit as any)._seed({ id: 1, key: "k", timestamp: oldTime });
    (dbMock.rateLimit as any)._seed({ id: 2, key: "k", timestamp: oldTime });
    (dbMock.rateLimit as any)._seed({ id: 3, key: "k", timestamp: freshTime });
    await cleanOldRateLimits();
    const rows = (dbMock.rateLimit as any)._rows();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(3);
  });

  it("does nothing when there are no old rows", async () => {
    (dbMock.rateLimit as any)._seed({
      id: 1,
      key: "k",
      timestamp: new Date(),
    });
    await cleanOldRateLimits();
    expect((dbMock.rateLimit as any)._rows()).toHaveLength(1);
  });

  it("does not throw on DB error", async () => {
    const original = dbMock.rateLimit.deleteMany;
    (dbMock.rateLimit as any).deleteMany = async () => {
      throw new Error("db unavailable");
    };
    await expect(cleanOldRateLimits()).resolves.toBeUndefined();
    (dbMock.rateLimit as any).deleteMany = original;
  });
});
