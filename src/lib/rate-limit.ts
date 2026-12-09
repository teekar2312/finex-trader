import { db } from "@/lib/db";

/**
 * Sliding-window per-minute rate limit. Returns true if the action is allowed
 * (and inserts a row), false if the limit has been exceeded.
 *
 * Uses the RateLimit table (cleaned periodically by cleanOldRateLimits).
 */
export async function checkRateLimit(key: string, maxPerMinute: number): Promise<boolean> {
  try {
    const since = new Date(Date.now() - 60 * 1000);
    const count = await db.rateLimit.count({
      where: { key, timestamp: { gte: since } },
    });
    if (count >= maxPerMinute) return false;
    await db.rateLimit.create({ data: { key } });
    return true;
  } catch {
    // On DB error, allow the action — never block trading because of a DB issue.
    return true;
  }
}

/** Delete rate-limit rows older than 5 minutes. Call occasionally from a cron. */
export async function cleanOldRateLimits(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - 5 * 60 * 1000);
    await db.rateLimit.deleteMany({ where: { timestamp: { lt: cutoff } } });
  } catch {
    // ignore
  }
}
