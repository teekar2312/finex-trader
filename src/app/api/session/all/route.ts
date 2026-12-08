import { NextResponse } from "next/server";
import { getSessionState, OVERLAPS, SESSIONS, sessionBands, overlapBands } from "@/lib/sessions";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = getSessionState(new Date());
  return NextResponse.json({
    sessions: SESSIONS,
    overlaps: OVERLAPS,
    bands: sessionBands(),
    overlapBands: overlapBands(),
    nowUtc: state.nowUtc,
    nowJakarta: state.nowJakarta,
    utcHour: state.utcHour,
    isWeekend: state.isWeekend,
    activeSessions: state.activeSessions.map((s) => s.id),
    tradingAllowed: state.tradingAllowed,
    blockReason: state.blockReason,
  });
}
