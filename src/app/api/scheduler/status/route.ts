import { NextResponse } from "next/server";
import { getSchedulerStatus } from "@/lib/scheduler";

export const dynamic = "force-dynamic";

/**
 * GET /api/scheduler/status — snapshot of the internal scheduler:
 * which jobs exist, when each last ran, and any errors. Consumed by the
 * dashboard status card so the trader can see the safety loop is alive.
 */
export async function GET() {
  return NextResponse.json(getSchedulerStatus());
}
