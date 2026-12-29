import { db } from "@/lib/db";

/**
 * Strategy cooldown guard (Tier-3 feature).
 *
 * After N consecutive losing trades, a strategy is "parked" for the rest of
 * the UTC day — new entries with that strategy are rejected with a clear
 * reason. This stops the classic revenge-trade spiral where a failing
 * strategy keeps firing bigger and bigger losses.
 *
 * Manual orders (no strategy tag) are never blocked — the human decides.
 */

export interface CooldownResult {
  blocked: boolean;
  reason: string | null;
  consecutiveLosses: number;
  strategy: string;
}

export async function checkStrategyCooldown(
  strategy: string | null | undefined,
  maxConsecutive: number,
  opts: { now?: Date } = {}
): Promise<CooldownResult> {
  if (!strategy) return { blocked: false, reason: null, consecutiveLosses: 0, strategy: "" };
  if (maxConsecutive <= 0) return { blocked: false, reason: null, consecutiveLosses: 0, strategy };

  const now = opts.now ?? new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const rows = await db.trade.findMany({
    where: {
      strategy,
      status: "CLOSED",
      closeTime: { gte: dayStart },
    },
    orderBy: { closeTime: "desc" },
    take: maxConsecutive,
  });

  if (rows.length < maxConsecutive) {
    return { blocked: false, reason: null, consecutiveLosses: rows.length, strategy };
  }

  const allLosses = rows.every((r) => (r.profit ?? 0) < 0);
  if (!allLosses) {
    // Count the actual trailing streak (most recent first).
    let streak = 0;
    for (const r of rows) {
      if ((r.profit ?? 0) < 0) streak++;
      else break;
    }
    return { blocked: false, reason: null, consecutiveLosses: streak, strategy };
  }

  return {
    blocked: true,
    reason:
      `Strategy '${strategy}' parked for today: ${rows.length} consecutive losses ` +
      `(limit ${maxConsecutive}). Review it in the Journal before re-enabling, or trade manually.`,
    consecutiveLosses: rows.length,
    strategy,
  };
}
