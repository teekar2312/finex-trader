import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getSymbols } from "@/lib/mt5-client";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const r = await getSymbols(s.mt5BridgeUrl);
  if (!r.ok) {
    // return configured pairs as a fallback list
    return NextResponse.json({ symbols: s.pairs.map((p) => ({ name: p.symbol, digits: p.digits, point: p.digits === 2 || p.digits === 3 ? 0.01 : 0.0001, bid: 0, ask: 0, description: p.display })), reachable: r.reachable, error: r.error });
  }
  return NextResponse.json({ symbols: r.data ?? [], reachable: true });
}
