import { NextResponse } from "next/server";
import { getSessionState, OVERLAPS, SESSIONS, sessionBands, overlapBands } from "@/lib/sessions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const enabled = s.session.enabledSessions;
  const state = getSessionState(new Date(), enabled);
  return NextResponse.json({
    sessions: SESSIONS,
    overlaps: OVERLAPS,
    bands: sessionBands(),
    overlapBands: overlapBands(),
    enabledSessions: enabled,
    nowUtc: state.nowUtc,
    nowJakarta: state.nowJakarta,
    utcHour: state.utcHour,
    isWeekend: state.isWeekend,
    // All sessions currently open in the market (regardless of user toggle)
    activeSessions: state.activeSessions.map((sess) => sess.id),
    // Sessions both open in market AND user-enabled (i.e. truly tradable right now)
    activeEnabledSessions: state.activeSessions
      .filter((sess) => enabled.includes(sess.id))
      .map((sess) => sess.id),
    tradingAllowed: state.tradingAllowed,
    blockReason: state.blockReason,
  });
}
