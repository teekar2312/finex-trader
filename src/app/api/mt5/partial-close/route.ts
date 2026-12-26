import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getPositions, getTick, partialClose } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { db } from "@/lib/db";
import { withErrorTracking } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

export const POST = withErrorTracking(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { ticket?: number; volume?: number };
  const ticket = Number(body.ticket);
  const volume = Number(body.volume);
  if (!Number.isFinite(ticket) || ticket <= 0) {
    return NextResponse.json({ error: "ticket required" }, { status: 400 });
  }
  if (!Number.isFinite(volume) || volume <= 0) {
    return NextResponse.json({ error: "volume required (> 0)" }, { status: 400 });
  }
  const s = await getSettings();
  // Get current position info
  const posR = await getPositions(s.mt5BridgeUrl);
  const pos = posR.ok ? (posR.data ?? []).find((p) => p.ticket === ticket) : null;
  if (!pos) {
    return NextResponse.json({ error: `Position ${ticket} not found` }, { status: 404 });
  }
  if (volume >= pos.volume) {
    return NextResponse.json({ error: `volume ${volume} must be less than position volume ${pos.volume}` }, { status: 400 });
  }
  // Tick for close-price reference (best-effort).
  let refClose = 0;
  const tickR = await getTick(s.mt5BridgeUrl, pos.symbol);
  if (tickR.ok && tickR.data) {
    refClose = pos.type === "BUY" ? tickR.data.bid : tickR.data.ask;
  }

  const r = await partialClose(s.mt5BridgeUrl, { ticket, volume });
  if (!r.ok || !r.data) {
    await log("error", "trade", `Partial close failed for ticket ${ticket}`, { error: r.error });
    return NextResponse.json({ error: r.error ?? "partial-close failed" }, { status: 502 });
  }
  const closePrice = r.data.closePrice || refClose || pos.openPrice;
  const remaining = r.data.remainingVolume ?? Math.max(0, pos.volume - volume);

  // Estimate profit on the closed portion: scale by (closedVol/totalVol) of position profit.
  const closedVol = Math.min(volume, pos.volume);
  const closedProfit = pos.profit !== 0 && pos.volume > 0 ? (pos.profit * closedVol / pos.volume) : 0;

  try {
    if (remaining <= 0) {
      // Fully closed (treat as full close)
      await db.trade.updateMany({
        where: { ticket },
        data: {
          status: "CLOSED",
          closeTime: new Date(),
          closePrice,
          profit: closedProfit,
        },
      });
    } else {
      // Mark parent as PARTIALLY_CLOSED.
      await db.trade.updateMany({
        where: { ticket },
        data: {
          status: "PARTIALLY_CLOSED",
        },
      });
      // Create a child Trade row representing the closed portion.
      // Synthetic ticket: decrement from the smallest existing ticket to stay
      // unique even when multiple partial closes happen in the same second.
      // (Negative range keeps synthetic IDs clearly separate from broker tickets.)
      let minTicket = 0;
      try {
        const extreme = await db.trade.findFirst({
          orderBy: { ticket: "asc" },
          select: { ticket: true },
        });
        minTicket = extreme?.ticket ?? 0;
      } catch {
        minTicket = 0;
      }
      const syntheticTicket = (minTicket < 0 ? minTicket : 0) - 1;
      await db.trade.create({
        data: {
          ticket: syntheticTicket,
          symbol: pos.symbol,
          type: pos.type,
          lots: closedVol,
          openPrice: pos.openPrice,
          closePrice,
          sl: pos.sl,
          tp: pos.tp,
          openTime: pos.openTime,
          closeTime: new Date(),
          profit: closedProfit,
          status: "CLOSED",
          parentTicket: ticket,
        },
      }).catch(() => {
        // ignore duplicate
      });
    }
  } catch {
    // ignore
  }

  await log("info", "trade", `Partial close: ticket ${ticket} closed ${closedVol} lots @ ${closePrice}, remaining ${remaining}`, { ticket, closedVol, remaining, closePrice });
  broadcast("position", { type: "partial-close", ticket, closedVol, remaining, closePrice });

  return NextResponse.json({
    ok: true,
    ticket,
    closedVol,
    remaining,
    closePrice,
    profit: closedProfit,
  });
});
