import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getBacktestCandles } from "@/lib/candle-store";
import { withErrorTracking } from "@/lib/error-tracking";
import type { Candle } from "@/types";

export const dynamic = "force-dynamic";

/**
 * GET /api/trades/replay?id=<tradeId>&tf=M15
 *
 * Trade replay data: the closed trade plus the M15 candles around its
 * lifetime (from the local candle store, falling back to the bridge).
 * Powers the candle-by-candle replay in the Performance view.
 */
export const GET = withErrorTracking(async (req: Request) => {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  const tf = url.searchParams.get("tf") || "M15";

  const trade = await db.trade.findUnique({ where: { id } }).catch(() => null);
  if (!trade) return NextResponse.json({ error: "trade not found" }, { status: 404 });
  if (trade.status !== "CLOSED" || !trade.closeTime) {
    return NextResponse.json({ error: "trade is not closed yet — replay needs a finished trade" }, { status: 400 });
  }

  const s = await getSettings();
  const from = new Date(new Date(trade.openTime).getTime() - 3 * 3600_000); // 3h context before entry
  const to = new Date(new Date(trade.closeTime).getTime() + 3600_000); // 1h context after exit

  const { candles, source } = await getBacktestCandles(s.mt5BridgeUrl, trade.symbol, tf, { from, to });
  const filtered: Candle[] = candles.filter((c) => c.time * 1000 >= from.getTime() - 90_000 && c.time * 1000 <= to.getTime() + 90_000);

  return NextResponse.json({
    ok: true,
    trade: {
      id: trade.id,
      ticket: trade.ticket,
      symbol: trade.symbol,
      type: trade.type,
      lots: trade.lots,
      openPrice: trade.openPrice,
      closePrice: trade.closePrice,
      sl: trade.sl,
      tp: trade.tp,
      openTime: trade.openTime,
      closeTime: trade.closeTime,
      profit: trade.profit,
      strategy: trade.strategy,
      exitReason: trade.exitReason,
    },
    candles: filtered,
    source,
  });
});
