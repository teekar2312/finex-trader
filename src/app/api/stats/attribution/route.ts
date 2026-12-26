import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionState } from "@/lib/sessions";
import { withErrorTracking } from "@/lib/error-tracking";
import type { AttributionRow } from "@/types";

export const dynamic = "force-dynamic";

/**
 * Attribution analytics: win rate & P&L matrix by strategy x session x symbol,
 * computed from CLOSED trades. The session bucket is derived from the UTC time
 * the trade was OPENED (overlap when 2+ sessions active, "none" outside).
 *
 * GET ?limit=1000 — analyze the last N closed trades.
 */
export const GET = withErrorTracking(async (req: Request) => {
  const url = new URL(req.url);
  const limit = Math.min(2000, Math.max(10, Number(url.searchParams.get("limit") || "500")));

  const trades = await db.trade.findMany({
    where: { status: "CLOSED", profit: { not: null } },
    orderBy: { closeTime: "desc" },
    take: limit,
  });

  const buckets = new Map<string, AttributionRow>();
  for (const t of trades) {
    const st = getSessionState(new Date(t.openTime));
    let session: string;
    if (st.isWeekend || (st.activeSessions.length === 0 && st.overlaps.length === 0)) {
      session = "none";
    } else if (st.overlaps.length > 0) {
      session = "overlap";
    } else {
      session = st.activeSessions[0]?.name ?? "none";
    }
    const strategy = t.strategy ?? "manual";
    const key = `${strategy}|${session}|${t.symbol}`;
    const row = buckets.get(key) ?? {
      key,
      strategy,
      session,
      symbol: t.symbol,
      trades: 0,
      wins: 0,
      winRate: 0,
      pnl: 0,
    };
    row.trades++;
    if ((t.profit ?? 0) > 0) row.wins++;
    row.pnl += t.profit ?? 0;
    buckets.set(key, row);
  }

  const rows = Array.from(buckets.values())
    .map((r) => ({
      ...r,
      winRate: r.trades > 0 ? Math.round((r.wins / r.trades) * 1000) / 1000 : 0,
      pnl: Math.round(r.pnl * 100) / 100,
    }))
    .sort((a, b) => b.pnl - a.pnl);

  return NextResponse.json({ ok: true, rows, analyzed: trades.length });
});
