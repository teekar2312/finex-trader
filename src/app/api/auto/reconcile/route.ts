import { NextResponse } from "next/server";
import { reconcilePositions } from "@/lib/reconciliation";
import { withErrorTracking } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint — call every 30 seconds (the internal scheduler does this
 * automatically; this route exists for manual triggering and external cron).
 *
 * Reconciles broker-side closes (SL/TP/stop-out) into the Trade table so
 * daily P&L, drawdown ladder and analytics stay accurate.
 */
export const POST = withErrorTracking(async () => {
  const summary = await reconcilePositions();
  return NextResponse.json({ ok: true, ...summary });
});

export async function GET() {
  return POST();
}
