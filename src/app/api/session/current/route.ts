import { NextResponse } from "next/server";
import { getSessionState } from "@/lib/sessions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(_req?: Request) {
  const s = await getSettings();
  const state = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
  return NextResponse.json({
    ...state,
    enabledSessions: s.session.enabledSessions,
    enabledOverlaps: s.session.enabledOverlaps,
    // Sessions both open in market AND user-enabled (truly tradable right now)
    activeEnabledSessions: state.activeSessions
      .filter((sess) => s.session.enabledSessions.includes(sess.id))
      .map((sess) => sess.id),
    // Overlaps both open in market AND user-enabled
    activeEnabledOverlaps: state.overlaps
      .filter((o) => s.session.enabledOverlaps.includes(o.id as "sydney-tokyo" | "london-newyork"))
      .map((o) => o.id),
  });
}
