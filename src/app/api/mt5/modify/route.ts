import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { modifyPosition } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";

export const dynamic = "force-dynamic";

interface ModifyBody {
  ticket: number;
  sl: number;
  tp: number;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Partial<ModifyBody>;
    const ticket = Number(body.ticket);
    const sl = Number(body.sl);
    const tp = Number(body.tp);
    if (!Number.isFinite(ticket) || ticket <= 0) {
      return NextResponse.json({ error: "ticket required" }, { status: 400 });
    }
    if (!Number.isFinite(sl) && !Number.isFinite(tp)) {
      return NextResponse.json({ error: "sl or tp required" }, { status: 400 });
    }
    const s = await getSettings();
    const r = await modifyPosition(s.mt5BridgeUrl, { ticket, sl, tp });
    if (!r.ok || !r.data) {
      await log("error", "trade", `Modify SL/TP failed for ticket ${ticket}`, { error: r.error });
      return NextResponse.json({ error: r.error ?? "modify failed" }, { status: 502 });
    }
    await log("info", "trade", `Modified SL/TP for ticket ${ticket}`, { ticket, sl, tp });
    broadcast("position-modified", { ticket, sl, tp });
    return NextResponse.json({ ok: true, ticket, sl, tp, modified: r.data.modified });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
