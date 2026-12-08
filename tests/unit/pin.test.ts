import { describe, expect, it, beforeEach } from "vitest";
import { setPin, verifyPin, hasPin, clearPin } from "@/lib/pin";
import { dbMock } from "../setup";

beforeEach(() => {
  (dbMock.pinStore as any)._reset();
});

describe("setPin", () => {
  it("stores a hash (not plaintext) in the PinStore", async () => {
    await setPin("1234");
    const rows = (dbMock.pinStore as any)._rows();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(1);
    expect(rows[0].pinHash).not.toBe("");
    expect(rows[0].pinHash).not.toBe("1234");
    // The hash is in "salt:hash" format (both hex).
    expect(rows[0].pinHash).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);
  });

  it("throws when PIN is shorter than 4 characters", async () => {
    await expect(setPin("123")).rejects.toThrow(/at least 4/);
    await expect(setPin("")).rejects.toThrow(/at least 4/);
  });

  it("overwrites existing PIN when called again", async () => {
    await setPin("1111");
    const firstHash = (dbMock.pinStore as any)._rows()[0].pinHash;
    await setPin("2222");
    const secondHash = (dbMock.pinStore as any)._rows()[0].pinHash;
    expect(secondHash).not.toBe(firstHash);
    expect((dbMock.pinStore as any)._rows()).toHaveLength(1);
  });
});

describe("verifyPin", () => {
  it("returns true for the correct PIN", async () => {
    await setPin("1234");
    expect(await verifyPin("1234")).toBe(true);
  });

  it("returns false for a wrong PIN", async () => {
    await setPin("1234");
    expect(await verifyPin("9999")).toBe(false);
  });

  it("returns true when no PIN is set (no protection)", async () => {
    // No setPin called -> upsert creates a row with empty pinHash.
    expect(await verifyPin("anything")).toBe(true);
  });

  it("returns false for empty PIN when a PIN is set", async () => {
    await setPin("1234");
    expect(await verifyPin("")).toBe(false);
  });

  it("returns false for null/undefined PIN when a PIN is set", async () => {
    await setPin("1234");
    // @ts-expect-error: test null input
    expect(await verifyPin(null)).toBe(false);
    expect(await verifyPin(undefined as unknown as string)).toBe(false);
  });
});

describe("hasPin", () => {
  it("returns false when no PIN has been set", async () => {
    expect(await hasPin()).toBe(false);
  });

  it("returns true after a PIN is set", async () => {
    await setPin("1234");
    expect(await hasPin()).toBe(true);
  });

  it("returns false after clearPin", async () => {
    await setPin("1234");
    await clearPin("1234");
    expect(await hasPin()).toBe(false);
  });
});

describe("clearPin", () => {
  it("clears the PIN when the correct PIN is provided", async () => {
    await setPin("1234");
    const ok = await clearPin("1234");
    expect(ok).toBe(true);
    expect(await hasPin()).toBe(false);
  });

  it("does NOT clear the PIN when the wrong PIN is provided", async () => {
    await setPin("1234");
    const ok = await clearPin("9999");
    expect(ok).toBe(false);
    expect(await hasPin()).toBe(true);
  });

  it("succeeds when no PIN is set (no protection)", async () => {
    const ok = await clearPin("anything");
    expect(ok).toBe(true);
  });
});

describe("PIN hash security", () => {
  it("uses a random salt so identical PINs produce different hashes", async () => {
    await setPin("1234");
    const h1 = (dbMock.pinStore as any)._rows()[0].pinHash;
    (dbMock.pinStore as any)._reset();
    await setPin("1234");
    const h2 = (dbMock.pinStore as any)._rows()[0].pinHash;
    expect(h1).not.toBe(h2);
  });
});
