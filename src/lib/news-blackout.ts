import { db } from "@/lib/db";
import type { NewsEvent } from "@/types";

/**
 * Per-pair news blackout.
 *
 * Every default pair (XAUUSD, EURUSD, GBPUSD, USDJPY) contains USD, so a
 * high-impact USD release (NFP, CPI, FOMC...) hits ALL of them. This guard
 * blocks new entries when a high-impact event affecting one of the pair's
 * constituent currencies is imminent (default: 30 min before) or just released
 * (default: 2 min after = Phase 1 "no-entry zone").
 *
 * The `news-only` strategy is exempt — trading the release IS its edge.
 */

/** Extract constituent currency codes from a symbol (XAUUSD -> [XAU, USD]). */
export function symbolCurrencies(symbol: string): string[] {
  let s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  // Broker suffixes (EURUSD.m, XAUUSDmicro): keep the leading 6 letters.
  if (s.length > 6) s = s.slice(0, 6);
  if (s.length !== 6) return [];
  return [s.slice(0, 3), s.slice(3, 6)];
}

/** Currencies that actually drive price for news purposes (XAU is priced in USD). */
export function newsRelevantCurrencies(symbol: string): string[] {
  return symbolCurrencies(symbol).filter((c) => c !== "XAU");
}

export interface BlackoutResult {
  blocked: boolean;
  reason: string | null;
  events: NewsEvent[];
}

/**
 * The next high-impact event (if any) affecting `currencies` within
 * `withinMin` minutes from now. Used by the open-position news protection
 * (move profitable positions to break-even shortly before the release).
 */
export async function nextHighImpactEvent(
  currencies: string[],
  withinMin: number,
  opts: { now?: Date } = {}
): Promise<NewsEvent | null> {
  if (currencies.length === 0) return null;
  const now = (opts.now ?? new Date()).getTime();
  const to = new Date(now + withinMin * 60_000);
  const rows = await db.newsEvent.findMany({
    where: {
      impact: "high",
      country: { in: currencies },
      time: { gte: new Date(now), lte: to },
    },
    orderBy: { time: "asc" },
    take: 1,
  });
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    id: r.id,
    externalId: r.externalId,
    time: r.time,
    country: r.country,
    event: r.event,
    impact: r.impact as "high" | "medium" | "low",
    previous: r.previous,
    forecast: r.forecast,
    actual: r.actual,
    deviation: r.deviation,
    phase: r.phase,
  };
}

/**
 * Check whether new entries for `symbol` are currently blocked by news.
 * Reads high-impact events from the NewsEvent table (populated by the
 * economic-calendar sync). When the table has no relevant rows the guard
 * passes silently (graceful degradation).
 */
export async function checkNewsBlackout(
  symbol: string,
  opts: {
    beforeMin: number;
    afterMin: number;
    now?: Date;
    /** news-only strategy (and manual override) bypasses the blackout. */
    exempt?: boolean;
  }
): Promise<BlackoutResult> {
  if (opts.exempt) return { blocked: false, reason: null, events: [] };

  const now = (opts.now ?? new Date()).getTime();
  const currencies = newsRelevantCurrencies(symbol);
  if (currencies.length === 0) return { blocked: false, reason: null, events: [] };

  const from = new Date(now - opts.afterMin * 60_000);
  const to = new Date(now + opts.beforeMin * 60_000);

  const rows = await db.newsEvent.findMany({
    where: {
      impact: "high",
      country: { in: currencies },
      time: { gte: from, lte: to },
    },
    orderBy: { time: "asc" },
    take: 20,
  });

  if (rows.length === 0) return { blocked: false, reason: null, events: [] };

  const events: NewsEvent[] = rows.map((r) => ({
    id: r.id,
    externalId: r.externalId,
    time: r.time,
    country: r.country,
    event: r.event,
    impact: r.impact as "high" | "medium" | "low",
    previous: r.previous,
    forecast: r.forecast,
    actual: r.actual,
    deviation: r.deviation,
    phase: r.phase,
  }));

  const first = events[0];
  const minutesToEvent = (first.time.getTime() - now) / 60_000;
  const timing =
    minutesToEvent > 0
      ? `in ${Math.ceil(minutesToEvent)} min (T-${Math.ceil(minutesToEvent)})`
      : `${Math.abs(Math.round(minutesToEvent))} min after release (Phase 1 no-entry zone)`;

  return {
    blocked: true,
    reason: `High-impact news blackout: ${first.country} ${first.event} ${timing}. Entry blocked for ${symbol}.`,
    events,
  };
}
