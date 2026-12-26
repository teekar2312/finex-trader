import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { syncCandlesFromBridge, candleCoverage } from "@/lib/candle-store";
import { log } from "@/lib/log";
import { withErrorTracking } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

/**
 * POST — sync candles from the MT5 bridge into the SQLite CandleBar store.
 * Body: { symbols?: string[], timeframe?: string (default M15), count?: number }
 * Defaults to all active pairs on M15.
 */
export const POST = withErrorTracking(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as {
    symbols?: string[];
    timeframe?: string;
    count?: number;
  };
  const s = await getSettings();
  const timeframe = body.timeframe ?? "M15";
  const count = Math.min(5000, Math.max(50, body.count ?? 1000));
  const symbols = (body.symbols && body.symbols.length > 0
    ? body.symbols
    : s.pairs.filter((p) => p.active).map((p) => p.symbol)
  ).map((x) => x.toUpperCase());

  const results: { symbol: string; ok: boolean; saved: number; coverage: Awaited<ReturnType<typeof candleCoverage>>; error?: string }[] = [];
  for (const symbol of symbols) {
    const r = await syncCandlesFromBridge(s.mt5BridgeUrl, symbol, timeframe, count);
    results.push({ symbol, ok: r.ok, saved: r.saved, coverage: r.coverage, error: r.error });
  }
  const saved = results.reduce((sum, r) => sum + r.saved, 0);
  await log("info", "system", `Candle sync ${timeframe}: ${saved} candles across ${symbols.length} symbols`);
  return NextResponse.json({ ok: results.some((r) => r.ok), timeframe, results });
});

/** GET — coverage report for the candle store. */
export const GET = withErrorTracking(async (req: Request) => {
  const url = new URL(req.url);
  const timeframe = url.searchParams.get("tf") ?? "M15";
  const s = await getSettings();
  const symbols = s.pairs.filter((p) => p.active).map((p) => p.symbol);
  const coverage: { symbol: string; timeframe: string; count: number; earliest: string | null; latest: string | null }[] = [];
  for (const symbol of symbols) {
    coverage.push(await candleCoverage(symbol, timeframe));
  }
  return NextResponse.json({ ok: true, timeframe, coverage });
});
