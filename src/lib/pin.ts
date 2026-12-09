import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { db } from "@/lib/db";

/**
 * PIN storage and verification.
 *
 * PINs are stored in the PinStore row (id=1) as a self-contained
 * `salt:hash` token using scrypt (Node built-in, no external deps). When no
 * PIN has ever been set, the column contains "" — in that case verifyPin
 * returns true (no PIN required).
 */

const KEY_LEN = 32;
const SCRYPT_N = 16384;

function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, KEY_LEN, { N: SCRYPT_N });
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyHash(pin: string, token: string): boolean {
  if (!token || !token.includes(":")) return false;
  const [saltHex, hashHex] = token.split(":");
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(pin, salt, KEY_LEN, { N: SCRYPT_N });
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function loadToken(): Promise<string> {
  const row = await db.pinStore.upsert({
    where: { id: 1 },
    create: { id: 1, pinHash: "" },
    update: {},
  });
  return row.pinHash;
}

/** True when a PIN has been configured. */
export async function hasPin(): Promise<boolean> {
  const t = await loadToken();
  return !!t;
}

/** Set the PIN. Overwrites any existing PIN. */
export async function setPin(pin: string): Promise<void> {
  if (!pin || pin.length < 4) {
    throw new Error("PIN must be at least 4 characters");
  }
  const token = hashPin(pin);
  await db.pinStore.upsert({
    where: { id: 1 },
    create: { id: 1, pinHash: token },
    update: { pinHash: token },
  });
}

/**
 * Verify a PIN against the stored hash. Returns true when:
 *  - no PIN is set (no protection enabled), OR
 *  - the provided PIN matches the stored hash.
 */
export async function verifyPin(pin: string): Promise<boolean> {
  const t = await loadToken();
  if (!t) return true;
  return verifyHash(pin ?? "", t);
}

/** Clear the stored PIN (after verifying the caller knows the current one). */
export async function clearPin(pin: string): Promise<boolean> {
  const ok = await verifyPin(pin);
  if (!ok) return false;
  await db.pinStore.upsert({
    where: { id: 1 },
    create: { id: 1, pinHash: "" },
    update: { pinHash: "" },
  });
  return true;
}
