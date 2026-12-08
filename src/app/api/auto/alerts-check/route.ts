import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getTick } from "@/lib/mt5-client";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { notify } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const s = await getSettings();
    const alerts = await db.priceAlert.findMany({
      where: { active: true, triggered: false },
    });
    let triggeredCount = 0;
    for (const a of alerts) {
      const tickR = await getTick(s.mt5BridgeUrl, a.symbol);
      if (!tickR.ok || !tickR.data) continue;
      const t = tickR.data;
      const hit = a.condition === "ABOVE" ? (t.bid >= a.price || t.ask >= a.price) : (t.bid <= a.price || t.ask <= a.price);
      if (!hit) continue;
      await db.priceAlert.update({
        where: { id: a.id },
        data: { triggered: true, triggeredAt: new Date() },
      }).catch(() => {
        // ignore
      });
      triggeredCount++;
      const msg = `*Price alert triggered*\n${a.symbol} ${a.condition} ${a.price}\nNow: bid ${t.bid} / ask ${t.ask}${a.note ? `\nNote: ${a.note}` : ""}`;
      await log("info", "system", `Price alert triggered: ${a.symbol} ${a.condition} ${a.price}`, { id: a.id });
      try {
        await notify("price_alert", msg);
      } catch {
        // ignore
      }
    }
    return NextResponse.json({ ok: true, triggered: triggeredCount, checked: alerts.length });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function GET() {
  return POST();
}
