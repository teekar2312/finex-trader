import { describe, expect, it, beforeEach } from "vitest";
import { log, verifyLogIntegrity, repairLogChain } from "@/lib/log";
import { dbMock } from "../setup";
import { createHash } from "node:crypto";

// Re-implement the same hash function the source uses (the function itself is
// not exported, so we mirror it to validate determinism + chain semantics).
function computeHash(prevHash: string | null, payload: { level: string; category: string; message: string }): string {
  const h = createHash("sha256");
  h.update(`${prevHash ?? ""}|${payload.level}|${payload.category}|${payload.message}`);
  return h.digest("hex");
}

describe("computeHash (mirror of source for determinism checks)", () => {
  it("is deterministic: same inputs -> same hash", () => {
    const a = computeHash(null, { level: "info", category: "system", message: "hello" });
    const b = computeHash(null, { level: "info", category: "system", message: "hello" });
    expect(a).toBe(b);
  });

  it("different prevHash -> different hash", () => {
    const a = computeHash(null, { level: "info", category: "system", message: "hello" });
    const b = computeHash("abc123", { level: "info", category: "system", message: "hello" });
    expect(a).not.toBe(b);
  });

  it("different message -> different hash", () => {
    const a = computeHash(null, { level: "info", category: "system", message: "hello" });
    const b = computeHash(null, { level: "info", category: "system", message: "world" });
    expect(a).not.toBe(b);
  });

  it("different level -> different hash", () => {
    const a = computeHash(null, { level: "info", category: "system", message: "hello" });
    const b = computeHash(null, { level: "warn", category: "system", message: "hello" });
    expect(a).not.toBe(b);
  });

  it("different category -> different hash", () => {
    const a = computeHash(null, { level: "info", category: "system", message: "hello" });
    const b = computeHash(null, { level: "info", category: "trade", message: "hello" });
    expect(a).not.toBe(b);
  });

  it("produces a 64-character hex SHA-256", () => {
    const h = computeHash(null, { level: "info", category: "system", message: "hello" });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("log() builds a hash chain", () => {
  beforeEach(() => {
    (dbMock.log as any)._reset();
  });

  it("first log has prevHash=null, hash=computeHash(null, ...)", async () => {
    await log("info", "system", "first message");
    const rows = (dbMock.log as any)._rows();
    expect(rows).toHaveLength(1);
    expect(rows[0].prevHash).toBeNull();
    const expected = computeHash(null, { level: "info", category: "system", message: "first message" });
    expect(rows[0].hash).toBe(expected);
  });

  it("second log's prevHash = first log's hash", async () => {
    await log("info", "system", "first");
    await log("warn", "trade", "second");
    const rows = (dbMock.log as any)._rows();
    expect(rows).toHaveLength(2);
    expect(rows[1].prevHash).toBe(rows[0].hash);
    const expected = computeHash(rows[0].hash, { level: "warn", category: "trade", message: "second" });
    expect(rows[1].hash).toBe(expected);
  });

  it("three logs form a continuous chain", async () => {
    await log("info", "system", "a");
    await log("warn", "trade", "b");
    await log("error", "risk", "c");
    const rows = (dbMock.log as any)._rows();
    expect(rows).toHaveLength(3);
    expect(rows[0].prevHash).toBeNull();
    expect(rows[1].prevHash).toBe(rows[0].hash);
    expect(rows[2].prevHash).toBe(rows[1].hash);
  });

  it("stores meta as JSON when provided", async () => {
    await log("info", "system", "with-meta", { foo: "bar", count: 42 });
    const rows = (dbMock.log as any)._rows();
    expect(rows[0].meta).toEqual({ foo: "bar", count: 42 });
  });

  it("does not throw when db fails (logging never breaks request)", async () => {
    // Force findFirst to throw.
    const original = dbMock.log.findFirst;
    (dbMock.log as any).findFirst = async () => {
      throw new Error("simulated db error");
    };
    await expect(log("info", "system", "should not throw")).resolves.toBeUndefined();
    (dbMock.log as any).findFirst = original;
  });
});

describe("verifyLogIntegrity", () => {
  beforeEach(() => {
    (dbMock.log as any)._reset();
  });

  it("returns empty array for a clean chain", async () => {
    await log("info", "system", "a");
    await log("warn", "trade", "b");
    await log("error", "risk", "c");
    const broken = await verifyLogIntegrity();
    expect(broken).toEqual([]);
  });

  it("returns empty array when no logs exist", async () => {
    const broken = await verifyLogIntegrity();
    expect(broken).toEqual([]);
  });

  it("detects tampering when a row's message is changed", async () => {
    await log("info", "system", "original");
    await log("warn", "trade", "second");
    // Tamper: modify the first row's message without updating its hash.
    const rows = (dbMock.log as any)._rows();
    rows[0].message = "TAMPERED";
    const broken = await verifyLogIntegrity();
    expect(broken.length).toBeGreaterThan(0);
    expect(broken.some((b: any) => b.id === rows[0].id)).toBe(true);
  });

  it("detects prevHash mismatch when a middle row is deleted", async () => {
    await log("info", "system", "a");
    await log("warn", "trade", "b");
    await log("error", "risk", "c");
    // Delete the middle row (simulate tampering).
    const rows = (dbMock.log as any)._rows();
    rows.splice(1, 1);
    const broken = await verifyLogIntegrity();
    // The third row's prevHash no longer matches the new previous row's hash.
    expect(broken.length).toBeGreaterThan(0);
  });

  it("skips rows with null hash (legacy pre-chain era)", async () => {
    // Manually insert a legacy row with null hash.
    (dbMock.log as any)._seed({
      id: 100,
      level: "info",
      category: "system",
      message: "legacy",
      prevHash: null,
      hash: null,
      createdAt: new Date(),
      meta: null,
    });
    await log("info", "system", "after-legacy");
    const broken = await verifyLogIntegrity();
    // The legacy row is skipped; the next row should start fresh from null prevHash.
    expect(broken).toEqual([]);
  });
});

describe("repairLogChain", () => {
  beforeEach(() => {
    (dbMock.log as any)._reset();
  });

  it("rebuilds a clean chain from tampered rows", async () => {
    await log("info", "system", "a");
    await log("warn", "trade", "b");
    await log("error", "risk", "c");
    // Tamper: corrupt middle row's hash.
    const rows = (dbMock.log as any)._rows();
    rows[1].hash = "corrupted";
    rows[2].prevHash = "corrupted";
    // Before repair, integrity check fails.
    let broken = await verifyLogIntegrity();
    expect(broken.length).toBeGreaterThan(0);
    // Repair.
    const fixed = await repairLogChain();
    expect(fixed).toBeGreaterThanOrEqual(1);
    // After repair, integrity check passes.
    broken = await verifyLogIntegrity();
    expect(broken).toEqual([]);
  });

  it("backfills null-hash rows", async () => {
    // Insert a legacy row with null hash.
    (dbMock.log as any)._seed({
      id: 1,
      level: "info",
      category: "system",
      message: "legacy",
      prevHash: null,
      hash: null,
      createdAt: new Date(),
      meta: null,
    });
    const fixed = await repairLogChain();
    expect(fixed).toBe(1);
    const rows = (dbMock.log as any)._rows();
    expect(rows[0].hash).not.toBeNull();
    expect(rows[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is idempotent (running twice on a clean chain fixes 0 rows)", async () => {
    await log("info", "system", "a");
    await log("warn", "trade", "b");
    await repairLogChain();
    const fixed = await repairLogChain();
    expect(fixed).toBe(0);
  });

  it("returns 0 when no logs exist", async () => {
    const fixed = await repairLogChain();
    expect(fixed).toBe(0);
  });
});
