import { NextResponse } from "next/server";
import { getSettings, saveSettings } from "@/lib/settings";
import { log } from "@/lib/log";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

interface SetTrailingBody {
  // Per-position toggle mode (used by PositionTable frontend)
  ticket?: number;
  active?: boolean;
  // Pair-config mode (used by TrailingStopForm settings)
  symbol?: string;
  enabled?: boolean;
  trailingPips?: number;
  activationPips?: number;
}

/**
 * GET /api/mt5/set-trailing?map=1
 *   Returns { trailing: { [ticket]: boolean } } for all open trades with trailing active.
 *
 * POST /api/mt5/set-trailing
 *   Two modes:
 *   - Per-position toggle: body { ticket, active } → updates Trade.trailingActive in DB.
 *   - Pair config: body { symbol, enabled, trailingPips?, activationPips? } → updates PairConfig in settings.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mapMode = url.searchParams.get("map") === "1";
  if (!mapMode) {
    return NextResponse.json({ error: "Use ?map=1" }, { status: 400 });
  }
  const rows = await db.trade.findMany({
    where: { status: { in: ["OPEN", "PARTIALLY_CLOSED"] }, trailingActive: true },
    select: { ticket: true },
  });
  const trailing: Record<string, boolean> = {};
  for (const r of rows) trailing[String(r.ticket)] = true;
  return NextResponse.json({ ok: true, trailing });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as SetTrailingBody;

    // Mode 1: per-position toggle
    if (typeof body.ticket === "number" && typeof body.active === "boolean") {
      const updated = await db.trade.updateMany({
        where: { ticket: body.ticket },
        data: { trailingActive: body.active },
      }).catch(() => ({ count: 0 }));
      await log("info", "trade", `Trailing ${body.active ? "enabled" : "disabled"} for ticket ${body.ticket}`, {
        ticket: body.ticket,
        active: body.active,
        updated: updated.count,
      });
      return NextResponse.json({ ok: true, ticket: body.ticket, active: body.active, updated: updated.count });
    }

    // Mode 2: pair config (TrailingStopForm)
    const s = await getSettings();
    const symbol = (body.symbol || "").toUpperCase();
    if (!symbol) {
      return NextResponse.json({ error: "symbol or ticket required" }, { status: 400 });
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
    await log("info", "trade", `Trailing stop config updated for ${symbol}`, { symbol, ...body });
    return NextResponse.json({
      ok: true,
      symbol,
      pairs: pairs.filter((p) => p.symbol.toUpperCase() === symbol),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
