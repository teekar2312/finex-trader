import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getPositions, getTick, modifyPosition, getBridgeTrailingState, MAGIC_NUMBER } from "@/lib/mt5-client";
import { applyTrailingStop } from "@/lib/trailing";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

/**
 * Fallback trailing check (runs every ~15s from the internal scheduler).
 *
 * When the Python bridge has the fast trailing loop (bridge-side, every 5s),
 * tickets registered there are SKIPPED here so we never double-modify the
 * same position. This cron only covers bridges without the fast loop and
 * pair-config trailing that has not been registered per-ticket.
 */
export async function POST() {
  try {
    const s = await getSettings();
    const posR = await getPositions(s.mt5BridgeUrl);
    if (!posR.ok) {
      return NextResponse.json({ ok: true, modified: 0, error: posR.error });
    }

    // Tickets already managed by the bridge-side 5s loop.
    const stateR = await getBridgeTrailingState(s.mt5BridgeUrl);
    const bridgeManaged = new Set(
      Object.keys(stateR.data?.trailing ?? {}).map((k) => Number(k)).filter((n) => Number.isFinite(n))
    );

    const positions = posR.data ?? [];
    let modified = 0;
    for (const p of positions) {
      if (bridgeManaged.has(p.ticket)) continue; // handled by the fast loop
      // Only manage orders placed by this bot.
      // (Mt5Position doesn't carry magic; we trail all positions the user holds.)
      const pair = s.pairs.find((x) => x.symbol === p.symbol);
      if (!pair) continue;
      if (!pair.trailingStopPips || !pair.trailingActivationPips) continue;
      const tickR = await getTick(s.mt5BridgeUrl, p.symbol);
      if (!tickR.ok || !tickR.data) continue;
      const tr = applyTrailingStop(p, tickR.data, pair);
      if (!tr.shouldModify) continue;
      // Mirror existing TP (modify endpoint requires both sl and tp).
      const r = await modifyPosition(s.mt5BridgeUrl, {
        ticket: p.ticket,
        sl: tr.newSl,
        tp: p.tp,
      });
      if (r.ok && r.data?.modified) {
        modified++;
        await log("info", "trade", `Trailing SL updated: ticket ${p.ticket} new SL ${tr.newSl} (profit ${tr.profitPips.toFixed(1)}p)`, { ticket: p.ticket, newSl: tr.newSl, profitPips: tr.profitPips });
      } else {
        await log("warn", "trade", `Trailing modify failed: ticket ${p.ticket}`, { error: r.error });
      }
    }
    return NextResponse.json({ ok: true, modified, bridgeManaged: bridgeManaged.size, magic: MAGIC_NUMBER });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function GET() {
  return POST();
}
