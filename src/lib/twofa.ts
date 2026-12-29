import { db } from "@/lib/db";
import { encrypt, decrypt } from "@/lib/crypto";
import { generateTotpSecret, verifyTotp } from "@/lib/totp";

/**
 * Two-factor authentication storage (TOTP).
 *
 * Secrets live in the Setting table, AES-256-GCM encrypted with the app
 * ENCRYPTION_KEY (same key store as API keys). Two states:
 *   - pending:  secret generated, awaiting first-token confirmation
 *   - enabled:  secret active; unlock requires a valid 6-digit code
 */

const KEY_ENABLED = "twofa_enabled";
const KEY_SECRET = "twofa_secret_enc";
const KEY_PENDING = "twofa_pending_enc";

async function readKey(key: string): Promise<string> {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return "";
  return row.encrypted ? decrypt(row.value) : row.value;
}

async function writeKey(key: string, plain: string): Promise<void> {
  const enc = encrypt(plain);
  await db.setting.upsert({
    where: { key },
    create: { key, value: enc, encrypted: true },
    update: { value: enc, encrypted: true },
  });
}

async function deleteKey(key: string): Promise<void> {
  await db.setting.deleteMany({ where: { key } });
}

export async function is2faEnabled(): Promise<boolean> {
  return (await readKey(KEY_ENABLED)) === "true" && !!(await readKey(KEY_SECRET));
}

/** Has a setup been started but not yet confirmed? */
export async function hasPending2fa(): Promise<boolean> {
  return !!(await readKey(KEY_PENDING));
}

/**
 * Start setup: generate + persist a pending secret, return it (plain, one
 * time) so the UI can show the QR. The secret only becomes active after
 * confirmSetup() succeeds with a valid token.
 */
export async function start2faSetup(): Promise<{ secret: string }> {
  const secret = generateTotpSecret();
  await writeKey(KEY_PENDING, secret);
  return { secret };
}

/** Activate the pending secret after the user proves their authenticator works. */
export async function confirm2faSetup(token: string): Promise<boolean> {
  const pending = await readKey(KEY_PENDING);
  if (!pending) return false;
  if (!verifyTotp(pending, token)) return false;
  await writeKey(KEY_SECRET, pending);
  await writeKey(KEY_ENABLED, "true");
  await deleteKey(KEY_PENDING);
  return true;
}

/** Verify a token against the ACTIVE secret (unlock flow). */
export async function verifyActive2fa(token: string): Promise<boolean> {
  const secret = await readKey(KEY_SECRET);
  if (!secret) return false;
  return verifyTotp(secret, token);
}

/** Disable 2FA — requires a valid current token (or the order PIN fallback). */
export async function disable2fa(token: string): Promise<boolean> {
  const secret = await readKey(KEY_SECRET);
  if (!secret) return true; // nothing to disable
  if (!verifyTotp(secret, token)) return false;
  await deleteKey(KEY_SECRET);
  await deleteKey(KEY_PENDING);
  await deleteKey(KEY_ENABLED);
  return true;
}

/** Cancel a pending setup without activating it. */
export async function cancel2faSetup(): Promise<void> {
  await deleteKey(KEY_PENDING);
}
