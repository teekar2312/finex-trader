import { describe, expect, it } from "vitest";
import { encrypt, decrypt, maskSecret } from "@/lib/crypto";

describe("encrypt / decrypt (AES-256-GCM)", () => {
  it("encrypt('hello') -> decrypt -> 'hello'", () => {
    const token = encrypt("hello");
    expect(token).not.toBe("hello");
    expect(token).toContain(":");
    expect(decrypt(token)).toBe("hello");
  });

  it("encrypt('') -> ''", () => {
    expect(encrypt("")).toBe("");
  });

  it("decrypt('invalid') -> ''", () => {
    expect(decrypt("invalid")).toBe("");
  });

  it("decrypt('') -> ''", () => {
    expect(decrypt("")).toBe("");
  });

  it("decrypt('a:b:c') with garbage hex -> ''", () => {
    expect(decrypt("zz:yy:xx")).toBe("");
  });

  it("same plaintext encrypts to different ciphertext (IV randomness)", () => {
    const a = encrypt("same-text");
    const b = encrypt("same-text");
    expect(a).not.toBe(b);
    expect(decrypt(a)).toBe("same-text");
    expect(decrypt(b)).toBe("same-text");
  });

  it("tampered ciphertext fails to decrypt (GCM auth tag)", () => {
    const token = encrypt("secret-value");
    const parts = token.split(":");
    // Flip a byte in the ciphertext hex.
    const dataHex = parts[2];
    const tampered = dataHex.slice(0, -2) + (dataHex.slice(-2) === "00" ? "01" : "00");
    const tamperedToken = [parts[0], parts[1], tampered].join(":");
    expect(decrypt(tamperedToken)).toBe("");
  });

  it("tampered auth tag fails to decrypt", () => {
    const token = encrypt("secret-value");
    const parts = token.split(":");
    // Flip the last byte of the auth tag.
    const tagHex = parts[1];
    const tampered = tagHex.slice(0, -2) + (tagHex.slice(-2) === "00" ? "01" : "00");
    const tamperedToken = [parts[0], tampered, parts[2]].join(":");
    expect(decrypt(tamperedToken)).toBe("");
  });

  it("handles long plaintext (>1KB)", () => {
    const plain = "x".repeat(2048);
    const token = encrypt(plain);
    expect(decrypt(token)).toBe(plain);
  });

  it("handles unicode / emoji plaintext", () => {
    const plain = "Hèllo 世界 🌍";
    const token = encrypt(plain);
    expect(decrypt(token)).toBe(plain);
  });
});

describe("maskSecret", () => {
  it("maskSecret('sk-1234567890abcdef') -> '••••cdef'", () => {
    expect(maskSecret("sk-1234567890abcdef")).toBe("••••cdef");
  });

  it("maskSecret('ab') -> '****' (length <= 4)", () => {
    expect(maskSecret("ab")).toBe("****");
  });

  it("maskSecret('abcd') -> '****' (exactly 4 chars)", () => {
    expect(maskSecret("abcd")).toBe("****");
  });

  it("maskSecret('abcde') -> '••••bcde' (5 chars)", () => {
    expect(maskSecret("abcde")).toBe("••••bcde");
  });

  it("maskSecret('') -> ''", () => {
    expect(maskSecret("")).toBe("");
  });

  it("maskSecret(null/undefined) -> ''", () => {
    // @ts-expect-error: test null input
    expect(maskSecret(null)).toBe("");
    // @ts-expect-error: test undefined input
    expect(maskSecret(undefined)).toBe("");
  });

  it("does NOT leak the full secret (masked != input)", () => {
    const secret = "super-secret-api-key-12345";
    const masked = maskSecret(secret);
    expect(masked).not.toContain("super-secret-api-key");
    expect(masked).not.toBe(secret);
  });
});
