import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getAccount, getPositions, getTick, sendOrder, MAGIC_NUMBER } from "@/lib/mt5-client";
import { getSessionState } from "@/lib/sessions";
import { computeRiskStatus, positionSize, applyLadder, preTradeGuard } from "@/lib/risk";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { db } from "@/lib/db";
import type { OrderSide } from "@/types";

export const dynamic = "force-dynamic";

interface OrderBody {
  symbol: string;
  type: OrderSide;
  lots?: number;
  sl?: number;
  tp?: number;
  stopPips?: number;
  strategy?: string;
  aiProvider?: string;
  aiModel?: string;
  bypassSession?: boolean; // ignored for safety unless full-auto
  mode?: string;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as OrderBody;
  const symbol = (body.symbol || "").toUpperCase();
  const side: OrderSide = body.type === "SELL" ? "SELL" : "BUY";
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });

  const s = await getSettings();
  const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol);
  if (!pair) return NextResponse.json({ error: `Symbol ${symbol} not configured` }, { status: 400 });

  // 1) Session guard (respect user-enabled sessions AND overlaps)
  const session = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
  const fullAuto = body.mode === "full-auto";
  if (!session.tradingAllowed && !(fullAuto && body.bypassSession)) {
    await log("warn", "trade", `Order blocked by session: ${symbol} ${side}`, { reason: session.blockReason });
    return NextResponse.json({ error: `Trading blocked: ${session.blockReason}` }, { status: 403 });
  }

  // 2) Account + positions + tick (for accurate entry price) + risk status
  const acctR = await getAccount(s.mt5BridgeUrl);
  const posR = await getPositions(s.mt5BridgeUrl);
  const tickR = await getTick(s.mt5BridgeUrl, symbol);
  const account = acctR.ok ? acctR.data : null;
  const positions = posR.ok ? (posR.data ?? []) : [];
  if (!account) {
    return NextResponse.json(
      { error: "MT5 account unavailable. Ensure the bridge is running and connected (REAL account)." },
      { status: 502 }
    );
  }

  const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);

  // 3) Determine lots: explicit > computed from risk
  let lots = body.lots && body.lots > 0 ? body.lots : 0;
  const stopPips = body.stopPips && body.stopPips > 0 ? body.stopPips : pair.maxSlPips;
  if (!lots) {
    lots = positionSize(account.equity, s.risk.riskPercent, stopPips, pair.pipValue);
  }
  lots = applyLadder(lots, risk.sizeMultiplier);
  if (lots <= 0) return NextResponse.json({ error: "Computed lot size is zero" }, { status: 400 });

  // 4) Pre-trade guard
  const guard = preTradeGuard(risk, s.risk, lots, stopPips, pair.pipValue);
  if (!guard.ok) {
    await log("warn", "trade", `Order blocked by risk guard: ${symbol} ${side}`, { reason: guard.reason });
    return NextResponse.json({ error: guard.reason }, { status: 403 });
  }

  // 5) Compute SL/TP price using the latest tick (or midpoint)
  // pipSize: forex 5-digit = 0.0001; JPY 3-digit = 0.01; Gold 2-digit = 0.1
  const pipSize = pair.digits === 3 ? 0.01 : pair.digits === 2 ? 0.1 : 0.0001;
  const tick = tickR.ok ? tickR.data : null;
  const refPrice = tick ? (side === "BUY" ? tick.ask : tick.bid) : (positions.find((p) => p.symbol === symbol)?.openPrice ?? 0);
  if (!refPrice || refPrice <= 0) {
    return NextResponse.json({ error: "Cannot determine entry price: no live tick available" }, { status: 502 });
  }
  const entryGuess = refPrice;
  let sl = body.sl && body.sl > 0 ? body.sl : 0;
  let tp = body.tp && body.tp > 0 ? body.tp : 0;
  if (!sl) sl = side === "BUY" ? entryGuess - stopPips * pipSize : entryGuess + stopPips * pipSize;
  if (!tp) tp = side === "BUY" ? entryGuess + pair.targetPips * pipSize : entryGuess - pair.targetPips * pipSize;

  // 6) Send to bridge (broker-side stops mandatory)
  const orderR = await sendOrder(s.mt5BridgeUrl, {
    symbol,
    type: side,
    lots,
    sl,
    tp,
    deviation: 20,
    magic: MAGIC_NUMBER,
  });
  if (!orderR.ok || !orderR.data) {
    await log("error", "trade", `Order send failed: ${symbol} ${side} ${lots}`, { error: orderR.error });
    return NextResponse.json({ error: orderR.error ?? "Order send failed" }, { status: 502 });
  }

  const ticket = orderR.data.ticket;
  const openPrice = orderR.data.price;

  // 7) Persist trade row
  try {
    await db.trade.create({
      data: {
        ticket,
        symbol,
        type: side,
        lots,
        openPrice,
        sl,
        tp,
        openTime: new Date(),
        status: "OPEN",
        strategy: body.strategy ?? null,
        aiProvider: body.aiProvider ?? null,
        aiModel: body.aiModel ?? null,
      },
    });
  } catch {
    // ticket may already exist on retry; ignore
  }

  await log("info", "trade", `Order opened: ${symbol} ${side} ${lots} lots @ ${openPrice}`, { ticket, sl, tp });
  broadcast("position", { type: "open", ticket, symbol, side, lots, openPrice });

  return NextResponse.json({
    ok: true,
    ticket,
    openPrice,
    lots,
    sl,
    tp,
    side,
    symbol,
    riskPercentUsed: (stopPips * pair.pipValue * lots / Math.max(account.equity, 1)) * 100,
  });
}
