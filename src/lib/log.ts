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
  | "news";

function computeHash(prevHash: string | null, payload: {
  level: string;
  category: string;
  message: string;
  meta: unknown;
  createdAt: Date;
}): string {
  const h = createHash("sha256");
  h.update(`${prevHash ?? ""}|${JSON.stringify(payload)}`);
  return h.digest("hex");
}

/** Write a structured log entry to the database. Non-blocking, never throws. */
export async function log(
  level: LogLevel,
  category: LogCategory,
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  try {
    // Fetch the previous row's hash to chain onto.
    const prev = await db.log.findFirst({
      orderBy: { id: "desc" },
      select: { hash: true },
    });
    const prevHash = prev?.hash ?? null;
    const createdAt = new Date();
    const hash = computeHash(prevHash, { level, category, message, meta: meta ?? null, createdAt });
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
 */
export async function verifyLogIntegrity(): Promise<{ id: number; reason: string }[]> {
  const broken: { id: number; reason: string }[] = [];
  try {
    const rows = await db.log.findMany({ orderBy: { id: "asc" } });
    let prevHash: string | null = null;
    for (const r of rows) {
      // 1) prevHash must equal the previous row's hash.
      if (r.prevHash !== prevHash) {
        broken.push({ id: r.id, reason: "prevHash mismatch" });
      }
      // 2) recompute hash and compare.
      const expected = computeHash(prevHash, {
        level: r.level,
        category: r.category,
        message: r.message,
        meta: r.meta ?? null,
        createdAt: r.createdAt,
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
