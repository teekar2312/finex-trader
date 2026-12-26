import { db } from "@/lib/db";
import { getTiingoNews } from "@/lib/tiingo";
import type { NewsEvent } from "@/types";

/**
 * REAL economic calendar source.
 *
 * Problem: Tiingo's news API returns articles, NOT structured economic data —
 * previous/forecast/actual are always null there. Without those three numbers
 * the "Tiga Angka Emas" logic and the 3-phase timing never fire on real data.
 *
 * Solution: fetch the ForexFactory weekly JSON feed (free, no token required),
 * which carries Previous / Forecast / Actual for every release:
 *   https://nfs.faireconomy.media/ff_calendar_thisweek.json
 *   https://nfs.faireconomy.media/ff_calendar_nextweek.json
 *
 * Events are upserted into the NewsEvent table (deduped by externalId) so the
 * news-blackout guard and the news-only strategy work from the DB. Tiingo news
 * articles are merged in (when a token is configured) as extra context.
 */

const FF_THISWEEK = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const FF_NEXTWEEK = "https://nfs.faireconomy.media/ff_calendar_nextweek.json";

/** Raw shape of a ForexFactory calendar row. */
export interface FfEvent {
  title?: string;
  country?: string; // currency code: USD, EUR, GBP, JPY, ...
  date?: string; // ISO 8601 with offset
  impact?: string; // High | Medium | Low | Holiday
  forecast?: string;
  previous?: string;
  actual?: string;
}

function normalizeImpact(impact: string | undefined): "high" | "medium" | "low" {
  const v = (impact ?? "").toLowerCase();
  if (v === "high") return "high";
  if (v === "medium") return "medium";
  return "low";
}

/** Stable external id so weekly re-fetches upsert instead of duplicate. */
function ffExternalId(e: FfEvent, week: "this" | "next"): string {
  const key = `${e.country ?? ""}|${e.title ?? ""}|${e.date ?? ""}`;
  let h = 5381;
  for (let i = 0; i < key.length; i++) {
    h = ((h << 5) + h + key.charCodeAt(i)) & 0xffffffff;
  }
  return `ff-${week}-${(h >>> 0).toString(36)}`;
}

/** Map a ForexFactory row to our NewsEvent shape (pure — unit-testable). */
export function mapFfEvent(e: FfEvent, week: "this" | "next"): NewsEvent | null {
  if (!e.title || !e.date || !e.country) return null;
  const time = new Date(e.date);
  if (Number.isNaN(time.getTime())) return null;
  const impact = normalizeImpact(e.impact);
  if (impact === "low") return null; // only tradeable-relevant events
  const parseNum = (v?: string) => {
    if (v === undefined || v === null || v === "" || v === "​") return null;
    return String(v).trim();
  };
  return {
    externalId: ffExternalId(e, week),
    time,
    country: e.country.toUpperCase(),
    event: e.title,
    impact,
    previous: parseNum(e.previous),
    forecast: parseNum(e.forecast),
    actual: parseNum(e.actual),
    phase: 0,
  };
}

async function fetchJson(url: string, timeoutMs = 10000): Promise<FfEvent[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (finex-trader)" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as FfEvent[];
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch + persist the ForexFactory calendar (this week + next week). */
export async function syncForexFactoryCalendar(): Promise<{
  ok: boolean;
  saved: number;
  error?: string;
}> {
  const [thisWeek, nextWeek] = await Promise.all([fetchJson(FF_THISWEEK), fetchJson(FF_NEXTWEEK)]);
  if (!thisWeek && !nextWeek) {
    return { ok: false, saved: 0, error: "ForexFactory feed unreachable" };
  }

  const events: NewsEvent[] = [];
  for (const e of thisWeek ?? []) {
    const m = mapFfEvent(e, "this");
    if (m) events.push(m);
  }
  for (const e of nextWeek ?? []) {
    const m = mapFfEvent(e, "next");
    if (m) events.push(m);
  }

  let saved = 0;
  for (const ev of events) {
    try {
      await db.newsEvent.upsert({
        where: { externalId: ev.externalId },
        create: {
          externalId: ev.externalId,
          time: ev.time,
          country: ev.country,
          event: ev.event,
          impact: ev.impact,
          previous: ev.previous ?? null,
          forecast: ev.forecast ?? null,
          actual: ev.actual ?? null,
        },
        update: {
          // actual/forecast/previous fill in progressively as FF updates the feed
          actual: ev.actual ?? undefined,
          forecast: ev.forecast ?? undefined,
          previous: ev.previous ?? undefined,
        },
      });
      saved++;
    } catch {
      // ignore individual upsert failures
    }
  }
  return { ok: true, saved };
}

/** Read calendar events from the DB for a UTC time window (ISO strings). */
export async function dbEvents(fromIso: string, toIso: string): Promise<NewsEvent[]> {
  const rows = await db.newsEvent.findMany({
    where: { time: { gte: new Date(fromIso), lte: new Date(toIso) } },
    orderBy: { time: "asc" },
    take: 300,
  });
  return rows.map((r) => ({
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
}

export interface CalendarResult {
  events: NewsEvent[];
  source: "forexfactory" | "tiingo" | "db" | "empty";
  error?: string;
  synced: number;
}

/**
 * Main calendar aggregator used by /api/news/calendar:
 *  1. Try to sync ForexFactory (real Previous/Forecast/Actual).
 *  2. Read the requested window from the DB.
 *  3. If FF unreachable and a Tiingo token exists, fall back to Tiingo news.
 */
export async function getEconomicCalendar(
  tiingoToken: string,
  opts: { daysAhead?: number; daysBack?: number; now?: Date } = {}
): Promise<CalendarResult> {
  const now = opts.now ?? new Date();
  const daysAhead = opts.daysAhead ?? 7;
  const daysBack = opts.daysBack ?? 2;
  const from = new Date(now.getTime() - daysBack * 86400_000);
  const to = new Date(now.getTime() + daysAhead * 86400_000);

  const sync = await syncForexFactoryCalendar();
  let events = await dbEvents(from.toISOString(), to.toISOString());

  if (sync.ok && events.length > 0) {
    return { events, source: "forexfactory", synced: sync.saved };
  }

  // FF failed or DB empty -> Tiingo fallback (articles; numbers usually null).
  if (tiingoToken) {
    const { articles } = await getTiingoNews(tiingoToken, { limit: 100, tags: ["Economy", "Macro"] });
    const tiingoEvents: NewsEvent[] = articles
      .filter((a) => a.impact !== "low")
      .filter((a) => a.time >= from && a.time <= to)
      .map((a) => ({
        externalId: a.externalId,
        time: a.time,
        country: a.country,
        event: a.event,
        impact: a.impact,
        previous: a.previous ?? null,
        forecast: a.forecast ?? null,
        actual: a.actual ?? null,
        phase: 0,
      }));
    const merged = dedupeEvents([...events, ...tiingoEvents]);
    return {
      events: merged,
      source: sync.ok ? "db" : "tiingo",
      synced: sync.saved,
      error: sync.ok ? undefined : sync.error,
    };
  }

  return {
    events,
    source: events.length > 0 ? "db" : "empty",
    synced: sync.saved,
    error: sync.ok ? undefined : sync.error ?? "No calendar source available",
  };
}

function dedupeEvents(events: NewsEvent[]): NewsEvent[] {
  const seen = new Set<string>();
  const out: NewsEvent[] = [];
  for (const e of events) {
    if (seen.has(e.externalId)) continue;
    seen.add(e.externalId);
    out.push(e);
  }
  return out.sort((a, b) => a.time.getTime() - b.time.getTime());
}
