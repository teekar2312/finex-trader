import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { closePosition, getPositions, getTick } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { notify } from "@/lib/notifications";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { ticket?: number };
  const ticket = Number(body.ticket);
  if (!ticket) return NextResponse.json({ error: "ticket required" }, { status: 400 });

  const s = await getSettings();
  // grab current profit and entry for record before closing
  const posR = await getPositions(s.mt5BridgeUrl);
  const pos = posR.ok ? (posR.data ?? []).find((p) => p.ticket === ticket) : null;

  // Get latest tick to record accurate close price (bid for SELL close, ask for BUY close)
  let closePrice = pos?.openPrice ?? 0;
  if (pos) {
    const tickR = await getTick(s.mt5BridgeUrl, pos.symbol);
    if (tickR.ok && tickR.data) {
      // closing BUY = sell at bid; closing SELL = buy at ask
      closePrice = pos.type === "BUY" ? tickR.data.bid : tickR.data.ask;
    }
  }

  const r = await closePosition(s.mt5BridgeUrl, ticket);
  if (!r.ok) {
    await log("error", "trade", `Close failed for ticket ${ticket}`, { error: r.error });
    return NextResponse.json({ error: r.error ?? "Close failed" }, { status: 502 });
  }

  const profit = pos?.profit ?? 0;
  // update trade row
  try {
    await db.trade.updateMany({
      where: { ticket },
      data: {
        status: "CLOSED",
        closeTime: new Date(),
        closePrice,
        profit,
      },
    });
  } catch {
    // ignore
  }

  await log("info", "trade", `Position closed: ticket ${ticket}`, { profit, closePrice });
  broadcast("position", { type: "close", ticket });

  // Telegram notification (best-effort).
  try {
    const result = profit > 0 ? "WIN" : profit < 0 ? "LOSS" : "BE";
    await notify(
      "order_close",
      `*Position closed (${result})*\n${pos?.symbol ?? ""} ${pos?.type ?? ""} ${pos?.volume ?? 0} lots @ ${closePrice}\nProfit: ${profit.toFixed(2)}`
    );
  } catch {
    // ignore
  }

  return NextResponse.json({ ok: true, closed: r.data?.closed ?? false, ticket, profit, closePrice });
}
