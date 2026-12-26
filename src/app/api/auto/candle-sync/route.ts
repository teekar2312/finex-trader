import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { syncCandlesFromBridge } from "@/lib/candle-store";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint — call every 15 minutes.
 * Keeps the M15 candle store growing for every active pair so backtests and
 * walk-forward runs use accumulated real FINEX history.
 */
export async function POST() {
  const s = await getSettings();
  const symbols = s.pairs.filter((p) => p.active).map((p) => p.symbol);
  const results: { symbol: string; ok: boolean; saved: number }[] = [];
  for (const symbol of symbols) {
    const r = await syncCandlesFromBridge(s.mt5BridgeUrl, symbol, "M15", 200);
    results.push({ symbol, ok: r.ok, saved: r.saved });
  }
  const saved = results.reduce((sum, r) => sum + r.saved, 0);
  await log("info", "system", `Auto candle-sync: ${saved} M15 candles across ${symbols.length} symbols`);
  return NextResponse.json({ ok: true, saved, results });
}

export async function GET() {
  return POST();
}
