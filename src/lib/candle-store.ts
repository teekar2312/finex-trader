import { db } from "@/lib/db";
import { getCandles } from "@/lib/mt5-client";
import type { Candle, CandleCoverage } from "@/types";

/**
 * Candle persistence layer (SQLite CandleBar table).
 *
 * The bridge can only return the most recent N candles MT5 holds in memory —
 * once the app restarts or MT5's chart cache rotates, history is gone. This
 * store accumulates every fetched candle so the backtest engine and
 * walk-forward analysis run on YOUR broker's real history (FINEX prices, not
 * mock data).
 *
 * Sync flow: /api/mt5/sync-candles (manual) and /api/auto/candle-sync (cron)
 * pull from the bridge and upsert here; the backtest route reads from here
 * first and only falls back to a direct bridge call when the DB is empty.
 */

const CHUNK = 400;

export async function upsertCandles(
  symbol: string,
  timeframe: string,
  candles: Candle[]
): Promise<number> {
  if (candles.length === 0) return 0;

  // SQLite Prisma does not support createMany({skipDuplicates}), so filter
  // against existing rows in the fetched window before inserting.
  const times = candles.map((c) => new Date(c.time * 1000));
  const min = new Date(Math.min(...times.map((t) => t.getTime())));
  const max = new Date(Math.max(...times.map((t) => t.getTime())));
  const existing = await db.candleBar.findMany({
    where: { symbol, timeframe, time: { gte: min, lte: max } },
    select: { time: true },
  });
  const existingKeys = new Set(existing.map((e) => e.time.getTime()));
  const fresh = candles.filter((c) => !existingKeys.has(c.time * 1000));
  if (fresh.length === 0) return 0;

  let saved = 0;
  for (let i = 0; i < fresh.length; i += CHUNK) {
    const chunk = fresh.slice(i, i + CHUNK);
    try {
      await db.candleBar.createMany({
        data: chunk.map((c) => ({
          symbol,
          timeframe,
          time: new Date(c.time * 1000),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume ?? 0,
        })),
      });
      saved += chunk.length;
    } catch {
      // ignore bulk failures (e.g. unique race)
    }
  }
  return saved;
}

export async function getCandlesFromDb(
  symbol: string,
  timeframe: string,
  opts: { from?: Date; to?: Date; limit?: number } = {}
): Promise<Candle[]> {
  const where: Record<string, unknown> = { symbol, timeframe };
  if (opts.from || opts.to) {
    where.time = {
      ...(opts.from ? { gte: opts.from } : {}),
      ...(opts.to ? { lte: opts.to } : {}),
    };
  }
  const rows = await db.candleBar.findMany({
    where,
    orderBy: { time: "desc" },
    take: opts.limit ?? 5000,
  });
  // ascending order for chart/backtest engines
  return rows
    .map((r) => ({
      time: Math.floor(r.time.getTime() / 1000),
      open: r.open,
      high: r.high,
      low: r.low,
      close: r.close,
      volume: r.volume,
    }))
    .sort((a, b) => a.time - b.time);
}

export async function candleCoverage(
  symbol: string,
  timeframe: string
): Promise<CandleCoverage> {
  const agg = await db.candleBar.aggregate({
    where: { symbol, timeframe },
    _count: { _all: true },
    _min: { time: true },
    _max: { time: true },
  });
  return {
    symbol,
    timeframe,
    count: agg._count._all,
    earliest: agg._min.time ? agg._min.time.toISOString() : null,
    latest: agg._max.time ? agg._max.time.toISOString() : null,
  };
}

/**
 * Pull candles from the bridge and persist them. Returns the count of NEW
 * rows plus the coverage after the sync.
 */
export async function syncCandlesFromBridge(
  bridgeUrl: string,
  symbol: string,
  timeframe: string,
  count = 5000
): Promise<{ ok: boolean; saved: number; coverage: CandleCoverage; error?: string }> {
  const r = await getCandles(bridgeUrl, symbol, timeframe, count);
  if (!r.ok || !r.data || r.data.length === 0) {
    const coverage = await candleCoverage(symbol, timeframe);
    return {
      ok: false,
      saved: 0,
      coverage,
      error: r.error ?? "bridge returned no candles",
    };
  }
  await upsertCandles(symbol, timeframe, r.data);
  const coverage = await candleCoverage(symbol, timeframe);
  return { ok: true, saved: r.data.length, coverage };
}

/**
 * Best-effort candle source for the backtest engine: DB first (accumulated
 * history), bridge fallback (latest candles only).
 */
export async function getBacktestCandles(
  bridgeUrl: string,
  symbol: string,
  timeframe: string,
  opts: { from?: Date; to?: Date; count?: number } = {}
): Promise<{ candles: Candle[]; source: "db" | "bridge" }> {
  const dbCandles = await getCandlesFromDb(symbol, timeframe, {
    from: opts.from,
    to: opts.to,
    limit: opts.count ?? 5000,
  });
  if (dbCandles.length >= 100) {
    return { candles: dbCandles, source: "db" };
  }
  const r = await getCandles(bridgeUrl, symbol, timeframe, opts.count ?? 5000);
  if (r.ok && r.data && r.data.length > 0) {
    return { candles: r.data, source: "bridge" };
  }
  return { candles: dbCandles, source: dbCandles.length > 0 ? "db" : "bridge" };
}
