import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { closeAll, MAGIC_NUMBER } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { magic?: number; reason?: string };
  const magic = body.magic ?? MAGIC_NUMBER;
  const s = await getSettings();
  const r = await closeAll(s.mt5BridgeUrl, magic);
  if (!r.ok) {
    await log("error", "trade", "Close-all failed", { error: r.error });
    return NextResponse.json({ error: r.error ?? "Close-all failed" }, { status: 502 });
  }
  const closed = r.data?.closed ?? 0;
  // mark open trades closed (profit unknown without re-fetch)
  try {
    await db.trade.updateMany({
      where: { status: "OPEN" },
      data: { status: "CLOSED", closeTime: new Date() },
    });
  } catch {
    // ignore
  }
  await log("info", "trade", `Closed all positions (${closed})`, { reason: body.reason ?? "manual" });
  broadcast("position", { type: "close-all", closed });
  return NextResponse.json({ ok: true, closed });
}
