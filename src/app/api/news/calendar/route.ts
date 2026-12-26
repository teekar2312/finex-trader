import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getEconomicCalendar } from "@/lib/economic-calendar";

export const dynamic = "force-dynamic";

/**
 * Economic calendar with REAL Previous/Forecast/Actual numbers.
 * Primary source: ForexFactory weekly JSON feed (free, no token).
 * Fallback: Tiingo news articles (numbers usually null).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const days = Math.min(30, Math.max(1, Number(url.searchParams.get("days") || "7")));
  const s = await getSettings();
  const r = await getEconomicCalendar(s.tiingoToken, { daysAhead: days });
  return NextResponse.json({
    events: r.events,
    source: r.source,
    error: r.error,
    synced: r.synced,
    hasToken: Boolean(s.tiingoToken),
  });
}
