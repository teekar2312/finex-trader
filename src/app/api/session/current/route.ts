import { NextResponse } from "next/server";
import { getSessionState } from "@/lib/sessions";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const state = getSessionState(new Date(), s.session.enabledSessions);
  return NextResponse.json({
    ...state,
    enabledSessions: s.session.enabledSessions,
    // activeSessions here already reflects market hours; we also expose which of
    // those are user-enabled so the UI can render a dimmed state for disabled ones.
    activeEnabledSessions: state.activeSessions
      .filter((sess) => s.session.enabledSessions.includes(sess.id))
      .map((sess) => sess.id),
  });
}
