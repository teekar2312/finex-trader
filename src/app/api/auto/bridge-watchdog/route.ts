import { NextResponse } from "next/server";
import { runWatchdogCycle } from "@/lib/bridge-watchdog";
import { withErrorTracking } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

/**
 * Bridge watchdog check endpoint.
 *
 * Called by the frontend (Providers.tsx) every 60s to run ONE check cycle.
 * Returns the current watchdog state.
 */
export const POST = withErrorTracking(async () => {
  const state = await runWatchdogCycle();
  return NextResponse.json({
    bridgeUp: state.bridgeUp,
    consecutiveFailures: state.consecutiveFailures,
    lastDownAt: state.lastDownAt,
    lastUpAt: state.lastUpAt,
    totalDowntimeMs: state.totalDowntimeMs,
    failureCount: state.failureCount,
    lastError: state.lastError,
    checkedAt: state.lastCheckAt,
  });
});

export const GET = POST;
