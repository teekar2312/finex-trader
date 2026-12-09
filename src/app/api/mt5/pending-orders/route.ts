import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getPendingOrders } from "@/lib/mt5-client";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await getSettings();
    const r = await getPendingOrders(s.mt5BridgeUrl);
    const bridgeOrders = r.ok ? (r.data ?? []) : [];
    let dbOrders: { ticket: number; symbol: string; type: string; lots: number; price: number; sl: number; tp: number; status: string; strategy: string | null; createdAt: Date }[] = [];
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
          status: true,
          strategy: true,
          createdAt: true,
        },
      });
    } catch {
      // ignore
    }
    return NextResponse.json({
      ok: true,
      bridge: bridgeOrders,
      db: dbOrders,
      reachable: r.reachable,
      error: r.error,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
