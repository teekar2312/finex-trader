import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getHighImpactUsd } from "@/lib/tiingo";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const r = await getHighImpactUsd(s.tiingoToken, 1);
  return NextResponse.json({
    events: r.events,
    source: r.source,
    error: r.error,
    hasToken: Boolean(s.tiingoToken),
  });
}
