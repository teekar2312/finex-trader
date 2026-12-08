import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";

const ALGO = "aes-256-gcm";

function getKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY || "finex-indo-dev-key-change-me-32chars!!";
  // Derive a 32-byte key regardless of input length.
  return scryptSync(raw, "finex-indo-salt", 32);
}

/** Encrypt a plaintext string. Returns a self-contained token: iv:tag:cipher (hex). */
export function encrypt(plain: string): string {
  if (plain === "" || plain == null) return "";
  const key = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("hex"), tag.toString("hex"), enc.toString("hex")].join(":");
}

/** Decrypt a token produced by encrypt(). Returns "" for empty/invalid. */
export function decrypt(token: string): string {
  if (!token || !token.includes(":")) return "";
  try {
    const [ivHex, tagHex, dataHex] = token.split(":");
    const key = getKey();
    const decipher = createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
    return dec.toString("utf8");
  } catch {
    return "";
  }
}

/** Mask a secret for display: show last 4 chars only. */
export function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 4) return "****";
  return "••••" + value.slice(-4);
}
