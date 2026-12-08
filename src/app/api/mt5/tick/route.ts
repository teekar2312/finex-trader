import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getTick, mockTick } from "@/lib/mt5-client";
import { broadcast } from "@/lib/ws";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol") || "XAUUSD";

  const s = await getSettings();
  const r = await getTick(s.mt5BridgeUrl, symbol);
  if (!r.ok || !r.data) {
    const tick = mockTick(symbol);
    return NextResponse.json({ tick, reachable: r.reachable, mocked: true, error: r.error });
  }
  broadcast("tick", { symbol, tick: r.data });
  return NextResponse.json({ tick: r.data, reachable: true, mocked: false });
}
