import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getPendingOrders } from "@/lib/mt5-client";
import { db } from "@/lib/db";
import type { PendingOrderRow } from "@/types";

export const dynamic = "force-dynamic";

const PENDING_TYPES = ["BUY_STOP", "SELL_STOP", "BUY_LIMIT", "SELL_LIMIT"];

/**
 * GET /api/mt5/pending-orders
 * Merged view: live bridge orders (source of truth) enriched with DB strategy
 * info, plus DB ACTIVE rows the bridge no longer reports (e.g. after a bridge
 * restart). The `orders` array is what the UI consumes; `bridge`/`db` are kept
 * for diagnostics.
 */
export async function GET() {
  try {
    const s = await getSettings();
    const r = await getPendingOrders(s.mt5BridgeUrl);
    const bridgeOrders = r.ok ? (r.data ?? []) : [];

    let dbOrders: {
      ticket: number;
      symbol: string;
      type: string;
      lots: number;
      price: number;
      sl: number;
      tp: number;
      expiration: Date | null;
      status: string;
      strategy: string | null;
      createdAt: Date;
    }[] = [];
    try {
      dbOrders = await db.pendingOrder.findMany({
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "desc" },
        select: {
          ticket: true,
          symbol: true,
          type: true,
          lots: true,
          price: true,
          sl: true,
          tp: true,
          expiration: true,
          status: true,
          strategy: true,
          createdAt: true,
        },
      });
    } catch {
      // ignore
    }

    const orders: PendingOrderRow[] = [];
    const seen = new Set<number>();

    // Bridge rows first — they are live and authoritative.
    for (const b of bridgeOrders) {
      seen.add(b.ticket);
      const dbRow = dbOrders.find((d) => d.ticket === b.ticket);
      orders.push({
        ticket: b.ticket,
        symbol: b.symbol,
        type: (PENDING_TYPES.includes(b.type) ? b.type : "BUY_STOP") as PendingOrderRow["type"],
        lots: b.volume,
        price: b.price,
        sl: b.sl ?? 0,
        tp: b.tp ?? 0,
        expiration: b.expiration ? new Date(b.expiration * 1000).toISOString() : null,
        status: "ACTIVE",
        strategy: dbRow?.strategy ?? null,
      });
    }

    // DB-only rows (bridge restarted / unreachable but DB still tracked them).
    for (const d of dbOrders) {
      if (seen.has(d.ticket)) continue;
      orders.push({
        ticket: d.ticket,
        symbol: d.symbol,
        type: d.type as PendingOrderRow["type"],
        lots: d.lots,
        price: d.price,
        sl: d.sl,
        tp: d.tp,
        expiration: d.expiration ? d.expiration.toISOString() : null,
        status: d.status as PendingOrderRow["status"],
        strategy: d.strategy ?? null,
      });
    }

    return NextResponse.json({
      ok: true,
      orders,
      bridge: bridgeOrders,
      db: dbOrders,
      reachable: r.reachable,
      error: r.error,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
