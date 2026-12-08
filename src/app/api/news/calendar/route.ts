import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getCalendar } from "@/lib/tiingo";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const days = Number(new URLSearchParams().get("days") || "7");
  const r = await getCalendar(s.tiingoToken, days);
  return NextResponse.json({
    events: r.events,
    source: r.source,
    error: r.error,
    hasToken: Boolean(s.tiingoToken),
  });
}
