import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { closePosition, getPositions } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { ticket?: number };
  const ticket = Number(body.ticket);
  if (!ticket) return NextResponse.json({ error: "ticket required" }, { status: 400 });

  const s = await getSettings();
  // grab current profit for record before closing
  const posR = await getPositions(s.mt5BridgeUrl);
  const pos = posR.ok ? (posR.data ?? []).find((p) => p.ticket === ticket) : null;

  const r = await closePosition(s.mt5BridgeUrl, ticket);
  if (!r.ok) {
    await log("error", "trade", `Close failed for ticket ${ticket}`, { error: r.error });
    return NextResponse.json({ error: r.error ?? "Close failed" }, { status: 502 });
  }

  // update trade row
  try {
    await db.trade.updateMany({
      where: { ticket },
      data: {
        status: "CLOSED",
        closeTime: new Date(),
        closePrice: pos?.openPrice ?? 0,
        profit: pos?.profit ?? 0,
      },
    });
  } catch {
    // ignore
  }

  await log("info", "trade", `Position closed: ticket ${ticket}`, { profit: pos?.profit ?? 0 });
  broadcast("position", { type: "close", ticket });
  return NextResponse.json({ ok: true, closed: r.data?.closed ?? false, ticket, profit: pos?.profit ?? 0 });
}
