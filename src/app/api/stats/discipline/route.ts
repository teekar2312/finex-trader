import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { disciplineScore } from "@/lib/discipline";
import { withErrorTracking } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

/**
 * Discipline score: how well the last N closed trades followed the system's
 * own rules (session windows, broker-side SL, SL distance, holding time,
 * Phase-1 news avoidance).
 *
 * GET ?limit=100
 */
export const GET = withErrorTracking(async (req: Request) => {
  const url = new URL(req.url);
  const limit = Math.min(500, Math.max(10, Number(url.searchParams.get("limit") || "100")));

  const s = await getSettings();
  const trades = await db.trade.findMany({
    where: { status: "CLOSED" },
    orderBy: { closeTime: "desc" },
    take: limit,
  });

  // High-impact events from the calendar store for phase-1 checks.
  const since = trades.length
    ? trades.reduce((min, t) => (t.openTime < min ? t.openTime : min), trades[0].openTime)
    : new Date();
  const news = await db.newsEvent.findMany({
    where: { impact: "high", time: { gte: since } },
    select: { time: true, country: true },
    take: 500,
  });

  const report = disciplineScore(
    trades.map((t) => ({
      symbol: t.symbol,
      strategy: t.strategy,
      openTime: t.openTime,
      closeTime: t.closeTime,
      openPrice: t.openPrice,
      sl: t.sl,
      type: t.type,
    })),
    {
      pairs: s.pairs,
      maxHoldMinutes: s.risk.maxHoldMinutes ?? 60,
      phase1Minutes: s.risk.newsBlackoutAfterMin ?? 2,
      newsEvents: news.map((n) => ({ time: n.time, country: n.country })),
    }
  );

  return NextResponse.json({ ok: true, report });
});
