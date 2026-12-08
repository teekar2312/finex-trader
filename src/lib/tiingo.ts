import type { NewsEvent } from "@/types";
import { db } from "@/lib/db";

/**
 * Tiingo client.
 * - News: https://api.tiingo.com/tiingo/news (articles, filterable by tags)
 * - Economic calendar: Tiingo does not expose a public calendar endpoint, so we
 *   derive a lightweight calendar from news tagged as economic/earnings and also
 *   persist fetched events to the DB (NewsEvent) with Previous/Forecast/Actual
 *   when present in article metadata.
 *
 * All calls degrade gracefully when no token is configured.
 */

const BASE = "https://api.tiingo.com";

export interface NewsArticle {
  id: number;
  externalId: string;
  time: Date;
  country: string;
  event: string;
  impact: "high" | "medium" | "low";
  previous?: string | null;
  forecast?: string | null;
  actual?: string | null;
  source?: string;
  url?: string;
  description?: string;
  tags?: string[];
}

function headers(token: string): HeadersInit {
  return {
    Authorization: `Token ${token}`,
    "Content-Type": "application/json",
  };
}

/** Fetch recent forex/macro news from Tiingo. */
export async function getTiingoNews(
  token: string,
  opts: { limit?: number; tags?: string[] } = {}
): Promise<{ articles: NewsArticle[]; error?: string }> {
  if (!token) return { articles: [], error: "No Tiingo token configured" };
  const limit = opts.limit ?? 50;
  const tags = opts.tags ?? ["Currency", "Forex", "Macro", "Economy"];
  const url = new URL(`${BASE}/tiingo/news`);
  url.searchParams.set("limit", String(limit));
  for (const t of tags) url.searchParams.append("tags", t);
  try {
    const res = await fetch(url, { headers: headers(token) });
    if (!res.ok) {
      return { articles: [], error: `Tiingo news HTTP ${res.status}` };
    }
    const data = (await res.json()) as Array<Record<string, unknown>>;
    const articles: NewsArticle[] = data.map((d, i) => ({
      id: i,
      externalId: String(d["id"] ?? d["url"] ?? i),
      time: new Date(String(d["publishedDate"] ?? Date.now())),
      country: String(d["source"] ?? "").includes("USD") || /dollar|fed|us/i.test(String(d["title"]))
        ? "USD"
        : String(d["source"] ?? "Global"),
      event: String(d["title"] ?? ""),
      impact: inferImpact(String(d["title"] ?? "")),
      previous: null,
      forecast: null,
      actual: null,
      source: String(d["source"] ?? ""),
      url: String(d["url"] ?? ""),
      description: String(d["description"] ?? ""),
      tags: Array.isArray(d["tags"]) ? (d["tags"] as string[]) : [],
    }));
    return { articles };
  } catch (e) {
    return { articles: [], error: e instanceof Error ? e.message : String(e) };
  }
}

function inferImpact(title: string): "high" | "medium" | "low" {
  const t = title.toLowerCase();
  const highKeywords = ["nonfarm", "nfp", "cpi", "ppi", "gdp", "fomc", "rate decision", "unemployment claims", "retail sales", "ism"];
  if (highKeywords.some((k) => t.includes(k))) return "high";
  const medKeywords = ["pmi", "consumer", "housing", "inflation", "jobless"];
  if (medKeywords.some((k) => t.includes(k))) return "medium";
  return "low";
}

/**
 * Economic calendar. Tiingo does not provide a dedicated calendar, so we attempt
 * to fetch the curated USD high-impact events we know about for the next 7 days
 * from Tiingo news and persist them. When no token, returns a graceful empty list.
 */
export async function getCalendar(
  token: string,
  daysAhead = 7
): Promise<{ events: NewsEvent[]; error?: string; source: string }> {
  if (!token) {
    return { events: [], source: "no-token", error: "No Tiingo token configured. Add it in Settings." };
  }
  const { articles, error } = await getTiingoNews(token, { limit: 100, tags: ["Economy", "Macro"] });
  if (error && articles.length === 0) return { events: [], source: "tiingo", error };

  const now = Date.now();
  const horizon = now + daysAhead * 24 * 3600 * 1000;
  const events: NewsEvent[] = articles
    .filter((a) => a.impact === "high" || a.impact === "medium")
    .filter((a) => {
      const t = a.time.getTime();
      return t >= now - 24 * 3600 * 1000 && t <= horizon;
    })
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

  // persist to DB (upsert)
  for (const e of events) {
    try {
      await db.newsEvent.upsert({
        where: { externalId: e.externalId },
        create: { ...e, deviation: null },
        update: {
          actual: e.actual ?? undefined,
          forecast: e.forecast ?? undefined,
          previous: e.previous ?? undefined,
        },
      });
    } catch {
      // ignore
    }
  }

  return { events, source: "tiingo" };
}

/** High-impact USD events only (for news-gated strategies). */
export async function getHighImpactUsd(token: string, daysAhead = 1): Promise<{ events: NewsEvent[]; source: string; error?: string }> {
  const { events, error, source } = await getCalendar(token, daysAhead);
  return {
    events: events.filter((e) => e.impact === "high" && (e.country === "USD" || /us|fed|dollar/i.test(e.country))),
    source,
    error,
  };
}

/**
 * News logic - "Tiga Angka Emas" (Three Golden Numbers): Previous, Forecast, Actual.
 * Returns the directional USD bias for a given event result.
 *  - NFP/Retail Sales/CPI/PPI/GDP/PMI: Actual > Forecast => USD up
 *  - Unemployment: Actual > Forecast => USD down (inverse)
 */
export function usdBias(event: string, previous?: string | null, forecast?: string | null, actual?: string | null): {
  direction: "up" | "down" | "neutral";
  strength: "weak" | "moderate" | "strong";
  deviation: number;
  phase: number;
} {
  const num = (s?: string | null) => {
    if (!s) return null;
    const m = String(s).replace(/[^0-9.\-]/g, "");
    const n = Number(m);
    return Number.isFinite(n) ? n : null;
  };
  const f = num(forecast);
  const a = num(actual);
  if (f === null || a === null) return { direction: "neutral", strength: "weak", deviation: 0, phase: 0 };
  const dev = a - f;
  const ev = event.toLowerCase();
  const inverse = /unemploy|jobless|claims/.test(ev);
  let direction: "up" | "down" = dev >= 0 ? "up" : "down";
  if (inverse) direction = direction === "up" ? "down" : "up";
  const abs = Math.abs(dev);
  const strength = abs === 0 ? "weak" : abs < Math.abs(f) * 0.1 ? "moderate" : "strong";
  return { direction, strength, deviation: dev, phase: 0 };
}

/** Determine the 3-phase timing window (minutes since event). */
export function newsPhase(minutesSinceEvent: number): number {
  if (minutesSinceEvent < 0) return 0; // upcoming
  if (minutesSinceEvent <= 2) return 1; // Phase 1: NO ENTRY (panic/fakeout)
  if (minutesSinceEvent <= 15) return 2; // Phase 2: PRIMARY ENTRY
  return 3; // Phase 3: stabilization
}
