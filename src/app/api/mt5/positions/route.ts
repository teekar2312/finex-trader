import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getPositions } from "@/lib/mt5-client";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const r = await getPositions(s.mt5BridgeUrl);
  if (!r.ok) {
    return NextResponse.json({ positions: [], reachable: r.reachable, error: r.error });
  }
  return NextResponse.json({ positions: r.data ?? [], reachable: true });
}
