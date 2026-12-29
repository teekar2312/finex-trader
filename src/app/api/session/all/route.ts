import { NextResponse } from "next/server";
import { getSessionState, OVERLAPS, SESSIONS, sessionBands, overlapBands } from "@/lib/sessions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(_req?: Request) {
  const s = await getSettings();
  const enabled = s.session.enabledSessions;
  const enabledOv = s.session.enabledOverlaps;
  const state = getSessionState(new Date(), enabled, enabledOv);
  return NextResponse.json({
    sessions: SESSIONS,
    overlaps: OVERLAPS,
    bands: sessionBands(),
    overlapBands: overlapBands(),
    enabledSessions: enabled,
    enabledOverlaps: enabledOv,
    nowUtc: state.nowUtc,
    nowJakarta: state.nowJakarta,
    utcHour: state.utcHour,
    isWeekend: state.isWeekend,
    // All sessions currently open in the market (regardless of user toggle)
    activeSessions: state.activeSessions.map((sess) => sess.id),
    // All overlaps currently open in the market
    activeOverlaps: state.overlaps.map((o) => o.id),
    // Sessions both open in market AND user-enabled (i.e. truly tradable right now)
    activeEnabledSessions: state.activeSessions
      .filter((sess) => enabled.includes(sess.id))
      .map((sess) => sess.id),
    // Overlaps both open in market AND user-enabled
    activeEnabledOverlaps: state.overlaps
      .filter((o) => enabledOv.includes(o.id as "sydney-tokyo" | "london-newyork"))
      .map((o) => o.id),
    tradingAllowed: state.tradingAllowed,
    blockReason: state.blockReason,
  });
}
