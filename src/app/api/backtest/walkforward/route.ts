import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getBacktestCandles } from "@/lib/candle-store";
import { runWalkForward } from "@/lib/walkforward";
import { log } from "@/lib/log";
import { withErrorTracking } from "@/lib/error-tracking";
import type { WalkForwardResult } from "@/types";

export const dynamic = "force-dynamic";

/**
 * Walk-forward strategy selection on accumulated M15 candles.
 * Train on each fold, pick the best strategy, evaluate out-of-sample.
 *
 * POST { symbol: string, folds?: number (default 4) }
 */
export const POST = withErrorTracking(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { symbol?: string; folds?: number };
  const s = await getSettings();
  const symbol = (body.symbol || s.pairs.find((p) => p.active)?.symbol || "XAUUSD").toUpperCase();
  const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol);
  if (!pair) return NextResponse.json({ error: `Symbol ${symbol} not configured` }, { status: 400 });
  const folds = Math.min(8, Math.max(2, body.folds ?? 4));

  const { candles, source } = await getBacktestCandles(s.mt5BridgeUrl, symbol, "M15", { count: 5000 });
  if (candles.length < 200) {
    return NextResponse.json(
      {
        error:
          `Not enough M15 candles for ${symbol} (${candles.length}). ` +
          `Run "Sync Candles" on the Backtest page (or let /api/auto/candle-sync accumulate history) and retry.`,
        candles: candles.length,
      },
      { status: 400 }
    );
  }

  const result = runWalkForward({ symbol, candles, pairs: s.pairs, folds });
  await log("info", "system", `Walk-forward ${symbol}: ${result.folds.length} folds, OOS win ${(result.oosWinRate * 100).toFixed(1)}%, PF ${result.oosProfitFactor}`, {
    symbol,
    source,
    candles: candles.length,
  });
  return NextResponse.json({ ok: true, ...result, source } as WalkForwardResult & { ok: boolean; source: string });
});

export const GET = withErrorTracking(async (req: Request) => {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") || "").toUpperCase();
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  // Reuse POST logic via internal call shape.
  const s = await getSettings();
  const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol);
  if (!pair) return NextResponse.json({ error: `Symbol ${symbol} not configured` }, { status: 400 });
  const { candles, source } = await getBacktestCandles(s.mt5BridgeUrl, symbol, "M15", { count: 5000 });
  if (candles.length < 200) {
    return NextResponse.json({ error: `Not enough M15 candles for ${symbol} (${candles.length}). Sync first.`, candles: candles.length }, { status: 400 });
  }
  const result = runWalkForward({ symbol, candles, pairs: s.pairs, folds: 4 });
  return NextResponse.json({ ok: true, ...result, source });
});
