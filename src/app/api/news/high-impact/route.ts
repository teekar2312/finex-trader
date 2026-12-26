import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getEconomicCalendar } from "@/lib/economic-calendar";
import type { NewsEvent } from "@/types";

export const dynamic = "force-dynamic";

/**
 * High-impact USD events (for news-gated strategies and the Tiga Angka Emas
 * logic). Reads through the economic-calendar aggregator so Previous /
 * Forecast / Actual are real numbers when ForexFactory is reachable.
 */
export async function GET() {
  const s = await getSettings();
  const r = await getEconomicCalendar(s.tiingoToken, { daysAhead: 2, daysBack: 1 });
  const events: NewsEvent[] = r.events.filter(
    (e) => e.impact === "high" && (e.country === "USD" || /us|fed|dollar/i.test(e.country))
  );
  return NextResponse.json({
    events,
    source: r.source,
    error: r.error,
    hasToken: Boolean(s.tiingoToken),
  });
}
