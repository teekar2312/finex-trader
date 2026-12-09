import { NextResponse } from "next/server";
import { getSettings, saveSettings } from "@/lib/settings";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

interface SetTrailingBody {
  symbol?: string;
  enabled?: boolean;
  trailingPips?: number;
  activationPips?: number;
}

/**
 * Set trailing-stop parameters for a pair (or toggle globally). Persists to
 * the PairConfig in settings.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as SetTrailingBody;
    const s = await getSettings();
    const symbol = (body.symbol || "").toUpperCase();
    if (!symbol) {
      return NextResponse.json({ error: "symbol required" }, { status: 400 });
    }
    const pairs = s.pairs.map((p) => {
      if (p.symbol.toUpperCase() !== symbol) return p;
      const next = { ...p };
      if (body.enabled === false) {
        next.trailingStopPips = 0;
        next.trailingActivationPips = 0;
      } else {
        if (typeof body.trailingPips === "number") next.trailingStopPips = body.trailingPips;
        if (typeof body.activationPips === "number") next.trailingActivationPips = body.activationPips;
      }
      return next;
    });
    await saveSettings({ pairs });
    await log("info", "trade", `Trailing stop updated for ${symbol}`, { symbol, ...body });
    return NextResponse.json({ ok: true, symbol, pairs: pairs.filter((p) => p.symbol.toUpperCase() === symbol) });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
