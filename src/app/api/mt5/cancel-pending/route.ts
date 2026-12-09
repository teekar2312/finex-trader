import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { cancelPendingOrder } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { ticket?: number };
    const ticket = Number(body.ticket);
    if (!Number.isFinite(ticket) || ticket <= 0) {
      return NextResponse.json({ error: "ticket required" }, { status: 400 });
    }
    const s = await getSettings();
    const r = await cancelPendingOrder(s.mt5BridgeUrl, ticket);
    if (!r.ok || !r.data) {
      await log("error", "trade", `Cancel pending failed for ticket ${ticket}`, { error: r.error });
      return NextResponse.json({ error: r.error ?? "cancel failed" }, { status: 502 });
    }
    try {
      await db.pendingOrder.updateMany({
        where: { ticket },
        data: { status: "CANCELLED" },
      });
    } catch {
      // ignore
    }
    await log("info", "trade", `Pending order cancelled: ${ticket}`, { ticket });
    broadcast("pending-order", { type: "cancel", ticket });
    return NextResponse.json({ ok: true, ticket, cancelled: r.data.cancelled });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
