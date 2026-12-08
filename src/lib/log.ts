import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";

export type LogLevel = "info" | "warn" | "error";
export type LogCategory =
  | "system"
  | "trade"
  | "session"
  | "risk"
  | "ai"
  | "mt5"
  | "news";

/** Write a structured log entry to the database. Non-blocking, never throws. */
export async function log(
  level: LogLevel,
  category: LogCategory,
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  try {
    await db.log.create({
      data: {
        level,
        category,
        message,
        meta: meta ? (meta as Prisma.InputJsonValue) : undefined,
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
