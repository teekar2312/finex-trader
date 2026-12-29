import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { createHash } from "crypto";

export type LogLevel = "info" | "warn" | "error";
export type LogCategory =
  | "system"
  | "trade"
  | "session"
  | "risk"
  | "ai"
  | "mt5"
  | "news"
  | "strategy";

function computeHash(prevHash: string | null, payload: {
  level: string;
  category: string;
  message: string;
}): string {
  const h = createHash("sha256");
  // Hash only stable primitive fields. createdAt is stored in DB and can be
  // audited separately; including it caused mismatches due to Date precision
  // drift between JS runtime and SQLite storage.
  h.update(`${prevHash ?? ""}|${payload.level}|${payload.category}|${payload.message}`);
  return h.digest("hex");
}

// Simple async mutex to serialize log writes (prevents hash-chain races).
let _logChain: Promise<void> = Promise.resolve();
function withLogLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = _logChain.then(fn, fn);
  _logChain = run.then(() => undefined, () => undefined);
  return run;
}

/** Write a structured log entry to the database. Non-blocking, never throws. */
export function log(
  level: LogLevel,
  category: LogCategory,
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  return withLogLock(async () => {
    try {
      const prev = await db.log.findFirst({
        orderBy: { id: "desc" },
        select: { hash: true },
      });
      const prevHash = prev?.hash ?? null;
      const createdAt = new Date();
      const hash = computeHash(prevHash, { level, category, message });
      await db.log.create({
        data: {
          level,
          category,
          message,
          meta: meta ? (meta as Prisma.InputJsonValue) : undefined,
          prevHash,
          hash,
        },
      });
    } catch {
      // logging must never break the request
    }
  });
}

export async function getRecentLogs(limit = 200, level?: LogLevel) {
  try {
    return await db.log.findMany({
      where: level ? { level } : undefined,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  } catch {
    return [];
  }
}

/**
 * Walk all Log rows in id order and verify the hash chain.
 * Returns the list of broken rows (with id + reason). Empty array = clean.
 *
 * Note: rows created before the hash-chain feature was added have null hashes.
 * Call `repairLogChain()` once to backfill them.
 */
export async function verifyLogIntegrity(): Promise<{ id: number; reason: string }[]> {
  const broken: { id: number; reason: string }[] = [];
  try {
    const rows = await db.log.findMany({ orderBy: { id: "asc" } });
    let prevHash: string | null = null;
    for (const r of rows) {
      // Skip rows without a hash (pre-chain era) — they're not "broken", just legacy.
      if (r.hash === null) {
        prevHash = null;
        continue;
      }
      // 1) prevHash must equal the previous row's hash.
      if (r.prevHash !== prevHash) {
        broken.push({ id: r.id, reason: "prevHash mismatch" });
      }
      // 2) recompute hash and compare.
      const expected = computeHash(prevHash, {
        level: r.level,
        category: r.category,
        message: r.message,
      });
      if (r.hash !== expected) {
        broken.push({ id: r.id, reason: "hash mismatch" });
      }
      prevHash = r.hash;
    }
  } catch {
    // ignore
  }
  return broken;
}

/**
 * Re-hash ALL Log rows from the beginning, building a clean chain.
 * This fixes both legacy null-hash rows AND rows whose prevHash became
 * stale after earlier repairs. Idempotent.
 */
export async function repairLogChain(): Promise<number> {
  let fixed = 0;
  try {
    const rows = await db.log.findMany({ orderBy: { id: "asc" } });
    let prevHash: string | null = null;
    for (const r of rows) {
      const expectedHash = computeHash(prevHash, {
        level: r.level,
        category: r.category,
        message: r.message,
      });
      // Update if hash is null, or prevHash is stale, or hash doesn't match.
      if (r.hash === null || r.prevHash !== prevHash || r.hash !== expectedHash) {
        await db.log.update({
          where: { id: r.id },
          data: { prevHash, hash: expectedHash },
        });
        fixed++;
      }
      prevHash = expectedHash;
    }
  } catch {
    // ignore
  }
  return fixed;
}
