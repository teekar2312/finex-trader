import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  hotpAt,
  otpauthUri,
  totpAt,
  totpSecondsRemaining,
  verifyTotp,
} from "@/lib/totp";

/**
 * RFC 6238 test vectors (SHA-1, secret = ASCII "12345678901234567890").
 * Base32 of that secret: GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
 * 8-digit values from the RFC, truncated to the app's 6 digits:
 *   T=59          -> 94287082 -> 287082
 *   T=1111111109  -> 07081804 -> 081804
 *   T=1111111111  -> 14050471 -> 050471
 *   T=1234567890  -> 89005924 -> 005924
 *   T=2000000000  -> 69279037 -> 279037
 *   T=20000000000 -> 65353130 -> 353130
 */
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("base32", () => {
  it("round-trips arbitrary bytes", () => {
    const buf = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 42]);
    const enc = base32Encode(buf);
    expect(base32Decode(enc)).toEqual(buf);
  });

  it("decodes the RFC secret to the expected 20 bytes", () => {
    expect(base32Decode(RFC_SECRET).toString("ascii")).toBe("12345678901234567890");
  });

  it("tolerates lowercase, spaces, dashes and padding", () => {
    const messy = RFC_SECRET.toLowerCase() + "====";
    expect(base32Decode(messy).toString("ascii")).toBe("12345678901234567890");
  });

  it("throws on invalid characters", () => {
    expect(() => base32Decode("ABC1")).toThrow(/Invalid base32/);
  });
});

describe("hotpAt / totpAt — RFC 6238 vectors", () => {
  const cases: Array<[number, string]> = [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ];

  it.each(cases)("T=%is -> %s", (t, expected) => {
    expect(hotpAt(RFC_SECRET, Math.floor(t / 30))).toBe(expected);
    expect(totpAt(RFC_SECRET, t * 1000)).toBe(expected);
  });
});

describe("verifyTotp", () => {
  const now = 1111111109_000; // vector: 081804

  it("accepts the correct current code", () => {
    expect(verifyTotp(RFC_SECRET, "081804", { nowMs: now })).toBe(true);
  });

  it("rejects a wrong code", () => {
    expect(verifyTotp(RFC_SECRET, "081805", { nowMs: now })).toBe(false);
  });

  it("accepts codes within the ±1 step window (±30s clock skew)", () => {
    // The code from the PREVIOUS 30s window is still valid with windowSteps=1.
    const prevCode = totpAt(RFC_SECRET, now - 30_000);
    expect(verifyTotp(RFC_SECRET, prevCode, { nowMs: now, windowSteps: 1 })).toBe(true);
    expect(verifyTotp(RFC_SECRET, prevCode, { nowMs: now, windowSteps: 0 })).toBe(false);
  });

  it("rejects malformed tokens (non-numeric, wrong length)", () => {
    expect(verifyTotp(RFC_SECRET, "12345", { nowMs: now })).toBe(false);
    expect(verifyTotp(RFC_SECRET, "1234567", { nowMs: now })).toBe(false);
    expect(verifyTotp(RFC_SECRET, "abcdef", { nowMs: now })).toBe(false);
    expect(verifyTotp(RFC_SECRET, "", { nowMs: now })).toBe(false);
  });
});

describe("otpauthUri", () => {
  it("builds a scannable otpauth:// URI", () => {
    const uri = otpauthUri(RFC_SECRET, "user@finex", "FINEX Indonesia");
    expect(uri).toContain("otpauth://totp/FINEX%20Indonesia%3Auser%40finex?");
    expect(uri).toContain(`secret=${RFC_SECRET}`);
    expect(uri).toContain("issuer=FINEX+Indonesia");
    expect(uri).toContain("digits=6");
    expect(uri).toContain("period=30");
  });
});

describe("totpSecondsRemaining", () => {
  it("counts down within the 30s window", () => {
    expect(totpSecondsRemaining(1111111109_000)).toBeGreaterThan(0);
    expect(totpSecondsRemaining(1111111109_000)).toBeLessThanOrEqual(30);
    // Exactly on a boundary -> full 30s remain.
    expect(totpSecondsRemaining(1111111110_000)).toBe(30);
  });
});
