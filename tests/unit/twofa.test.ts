import { describe, expect, it } from "vitest";
import {
  cancel2faSetup,
  confirm2faSetup,
  disable2fa,
  hasPending2fa,
  is2faEnabled,
  start2faSetup,
  verifyActive2fa,
} from "@/lib/twofa";
import { totpAt, verifyTotp } from "@/lib/totp";
import { dbMock } from "../setup";

describe("twofa storage lifecycle", () => {
  it("disabled by default", async () => {
    expect(await is2faEnabled()).toBe(false);
    expect(await hasPending2fa()).toBe(false);
  });

  it("setup -> pending (not yet enabled)", async () => {
    const { secret } = await start2faSetup();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/); // 160-bit base32
    expect(await hasPending2fa()).toBe(true);
    expect(await is2faEnabled()).toBe(false); // still inactive
    // The secret must be stored ENCRYPTED, never in plaintext.
    const row = dbMock.setting._rows().find((r) => r.key === "twofa_pending_enc") as { value: string; encrypted: boolean };
    expect(row.encrypted).toBe(true);
    expect(row.value).not.toContain(secret);
    expect(row.value).toContain(":"); // iv:tag:cipher format
  });

  it("confirm with the wrong token fails and stays pending", async () => {
    const { secret } = await start2faSetup();
    const wrong = totpAt(secret) === "000000" ? "000001" : "000000";
    expect(await confirm2faSetup(wrong)).toBe(false);
    expect(await is2faEnabled()).toBe(false);
    expect(await hasPending2fa()).toBe(true);
  });

  it("confirm with the correct token activates 2FA", async () => {
    const { secret } = await start2faSetup();
    const token = totpAt(secret);
    expect(await confirm2faSetup(token)).toBe(true);
    expect(await is2faEnabled()).toBe(true);
    expect(await hasPending2fa()).toBe(false); // pending consumed
  });

  it("verifyActive2fa accepts the live code and rejects others", async () => {
    const { secret } = await start2faSetup();
    await confirm2faSetup(totpAt(secret));

    const good = totpAt(secret);
    expect(await verifyActive2fa(good)).toBe(true);
    expect(await verifyActive2fa("000000" === good ? "111111" : "000000")).toBe(false);
  });

  it("disable requires a valid token", async () => {
    const { secret } = await start2faSetup();
    await confirm2faSetup(totpAt(secret));

    expect(await disable2fa("999999")).toBe(false);
    expect(await is2faEnabled()).toBe(true);

    expect(await disable2fa(totpAt(secret))).toBe(true);
    expect(await is2faEnabled()).toBe(false);
    // All keys cleaned up
    const keys = dbMock.setting._rows().map((r) => r.key);
    expect(keys).not.toContain("twofa_secret_enc");
    expect(keys).not.toContain("twofa_enabled");
  });

  it("cancel aborts a pending setup", async () => {
    await start2faSetup();
    await cancel2faSetup();
    expect(await hasPending2fa()).toBe(false);
    expect(await is2faEnabled()).toBe(false);
  });

  it("enable -> disable -> re-enable works repeatedly", async () => {
    for (let i = 0; i < 2; i++) {
      const { secret } = await start2faSetup();
      await confirm2faSetup(totpAt(secret));
      expect(await is2faEnabled()).toBe(true);
      await disable2fa(totpAt(secret));
      expect(await is2faEnabled()).toBe(false);
    }
  });
});

describe("secret encryption at rest", () => {
  it("ENCRYPTION_KEY-derived storage differs from plaintext and round-trips", async () => {
    const { secret } = await start2faSetup();
    await confirm2faSetup(totpAt(secret));
    // Functional proof that decryption round-trips: verification still works.
    expect(await verifyActive2fa(totpAt(secret))).toBe(true);
    // And the underlying TOTP verify agrees (sanity of the totp lib itself).
    expect(verifyTotp(secret, totpAt(secret))).toBe(true);
  });
});
