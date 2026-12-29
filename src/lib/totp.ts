import { createHmac, randomBytes, timingSafeEqual } from "crypto";

/**
 * TOTP (RFC 6238) — time-based one-time passwords, Google Authenticator
 * compatible. Used as the second factor for unlocking the trading session
 * (2FA). SHA-1 / 6 digits / 30-second step = the de-facto authenticator
 * standard every phone app supports.
 */

const STEP_SECONDS = 30;
const DIGITS = 6;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Encode bytes as RFC 4648 base32 (no padding). */
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

/** Decode RFC 4648 base32 (padding/space/dash tolerant). */
export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s-=]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid base32 character: ${ch}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Generate a new 160-bit secret (base32, 32 chars) — standard TOTP length. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP (RFC 4226) at a specific counter. */
export function hotpAt(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac("sha1", key).update(msg).digest();
  // Dynamic truncation (RFC 4226 §5.3)
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(code % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** TOTP code for the time window containing `nowMs`. */
export function totpAt(secretBase32: string, nowMs: number = Date.now()): string {
  const counter = Math.floor(nowMs / 1000 / STEP_SECONDS);
  return hotpAt(secretBase32, counter);
}

/** Current time-step counter. */
export function currentTotpCounter(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / STEP_SECONDS);
}

/**
 * Verify a user-supplied 6-digit token with ±`windowSteps` tolerance
 * (default 1 = ±30s, standard clock-skew allowance). Constant-time compare.
 */
export function verifyTotp(
  secretBase32: string,
  token: string,
  opts: { nowMs?: number; windowSteps?: number } = {}
): boolean {
  if (!/^\d{6}$/.test(token ?? "")) return false;
  const now = opts.nowMs ?? Date.now();
  const windowSteps = opts.windowSteps ?? 1;
  const counter = currentTotpCounter(now);
  const a = Buffer.from(token);
  for (let d = -windowSteps; d <= windowSteps; d++) {
    const expected = Buffer.from(hotpAt(secretBase32, counter + d));
    if (expected.length === a.length && timingSafeEqual(expected, a)) return true;
  }
  return false;
}

/** Seconds remaining in the current 30s window (for UI countdowns). */
export function totpSecondsRemaining(nowMs: number = Date.now()): number {
  return STEP_SECONDS - (Math.floor(nowMs / 1000) % STEP_SECONDS);
}

/** otpauth:// URI for QR-scanning into authenticator apps. */
export function otpauthUri(secretBase32: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
