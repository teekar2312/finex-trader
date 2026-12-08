import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getCandles, mockCandles } from "@/lib/mt5-client";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol") || "XAUUSD";
  const tf = url.searchParams.get("tf") || url.searchParams.get("timeframe") || "M15";
  const count = Math.min(1000, Number(url.searchParams.get("count") || "200"));

  const s = await getSettings();
  const r = await getCandles(s.mt5BridgeUrl, symbol, tf, count);
  if (!r.ok || !r.data || r.data.length === 0) {
    // graceful fallback: mock candles for preview
    const candles = mockCandles(symbol, count, tf);
    return NextResponse.json({ candles, reachable: r.reachable, mocked: true, error: r.error });
  }
  return NextResponse.json({ candles: r.data, reachable: true, mocked: false });
}
