import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getAccount, getPositions, getTick, placePendingOrder, cancelPendingOrder, MAGIC_NUMBER } from "@/lib/mt5-client";
import { getSessionState } from "@/lib/sessions";
import { computeRiskStatus, positionSize, applyLadder, preTradeGuard } from "@/lib/risk";
import { checkSpread } from "@/lib/spread-guard";
import { checkNewsBlackout } from "@/lib/news-blackout";
import { isKillSwitchActive } from "@/lib/kill-switch";
import { hasPin, verifyPin } from "@/lib/pin";
import { checkRateLimit } from "@/lib/rate-limit";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { db } from "@/lib/db";
import type { OrderSide, PendingType } from "@/types";

export const dynamic = "force-dynamic";

interface PendingBody {
  symbol: string;
  type: PendingType;
  lots?: number;
  price: number;
  sl?: number;
  tp?: number;
  stopPips?: number;
  /** Unix seconds OR ISO/datetime-local string (the UI sends datetime-local). */
  expiration?: number | string;
  strategy?: string;
  aiProvider?: string;
  aiModel?: string;
  bypassSession?: boolean;
  mode?: string;
  pin?: string;
}

function pendingSide(t: PendingType): OrderSide {
  return t === "BUY_STOP" || t === "BUY_LIMIT" ? "BUY" : "SELL";
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as PendingBody;
    const symbol = (body.symbol || "").toUpperCase();
    if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
    const ptype = body.type;
    // Normalize expiration: accept unix seconds (number) or ISO/datetime-local
    // string from the UI's <input type="datetime-local">. Output: unix seconds.
    let expirationSec = 0;
    if (body.expiration !== undefined && body.expiration !== null && body.expiration !== 0 && body.expiration !== "") {
      const raw: unknown = body.expiration;
      if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
        expirationSec = Math.floor(raw);
      } else if (typeof raw === "string" && raw.trim()) {
        const parsed = Date.parse(raw);
        if (!Number.isNaN(parsed)) expirationSec = Math.floor(parsed / 1000);
      }
      if (expirationSec && expirationSec < Math.floor(Date.now() / 1000) + 60) {
        return NextResponse.json({ error: "Expiration must be at least 1 minute in the future" }, { status: 400 });
      }
      if (!expirationSec) {
        return NextResponse.json({ error: "Invalid expiration value" }, { status: 400 });
      }
    }
    if (ptype !== "BUY_STOP" && ptype !== "SELL_STOP" && ptype !== "BUY_LIMIT" && ptype !== "SELL_LIMIT") {
      return NextResponse.json({ error: "type must be BUY_STOP|SELL_STOP|BUY_LIMIT|SELL_LIMIT" }, { status: 400 });
    }
    const side = pendingSide(ptype);
    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
      return NextResponse.json({ error: "price required (pending price)" }, { status: 400 });
    }

    // 0) Kill switch
    if (await isKillSwitchActive()) {
      return NextResponse.json({ error: "Kill switch is active. Trading disabled." }, { status: 403 });
    }

    // 0b) Rate limit
    if (!(await checkRateLimit("order:global", 10))) {
      return NextResponse.json({ error: "Rate limit: max 10 orders/min" }, { status: 429 });
    }
    if (!(await checkRateLimit(`order:${symbol}`, 5))) {
      return NextResponse.json({ error: `Rate limit: max 5 ${symbol} orders/min` }, { status: 429 });
    }

    const s = await getSettings();
    const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol);
    if (!pair) return NextResponse.json({ error: `Symbol ${symbol} not configured` }, { status: 400 });

    // PIN check (manual + semi-auto only — full-auto bypasses since AI can't have a PIN)
    const mode = body.mode ?? s.tradingMode;
    const fullAuto = mode === "full-auto";
    if (!fullAuto && await hasPin()) {
      if (!(await verifyPin(body.pin ?? ""))) {
        return NextResponse.json({ error: "PIN required or incorrect" }, { status: 403 });
      }
    }

    // 1) Session guard
    const session = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
    if (!session.tradingAllowed && !(fullAuto && body.bypassSession)) {
      await log("warn", "trade", `Pending order blocked by session: ${symbol} ${ptype}`, { reason: session.blockReason });
      return NextResponse.json({ error: `Trading blocked: ${session.blockReason}` }, { status: 403 });
    }

    // 2) Account + positions + tick
    const acctR = await getAccount(s.mt5BridgeUrl);
    const posR = await getPositions(s.mt5BridgeUrl);
    const tickR = await getTick(s.mt5BridgeUrl, symbol);
    const account = acctR.ok ? acctR.data : null;
    const positions = posR.ok ? (posR.data ?? []) : [];
    if (!account) {
      return NextResponse.json(
        { error: "MT5 account unavailable. Ensure the bridge is running and connected." },
        { status: 502 }
      );
    }

    // 2b) News blackout per-pair (news-only strategy exempt).
    if (s.risk.newsBlackoutEnabled !== false) {
      const blackout = await checkNewsBlackout(symbol, {
        beforeMin: s.risk.newsBlackoutBeforeMin ?? 30,
        afterMin: s.risk.newsBlackoutAfterMin ?? 2,
        exempt: body.strategy === "news-only",
      });
      if (blackout.blocked) {
        await log("warn", "news", `Pending order blocked by news blackout: ${symbol} ${ptype}`, { reason: blackout.reason });
        return NextResponse.json({ error: blackout.reason, blockedBy: "news-blackout" }, { status: 403 });
      }
    }

    // 2c) Spread guard on the live tick.
    const tick = tickR.ok ? tickR.data : null;
    if (tick && (s.risk.maxSpreadPctOfTarget ?? 0) > 0) {
      const spread = checkSpread({
        bid: tick.bid,
        ask: tick.ask,
        digits: pair.digits,
        targetPips: pair.targetPips,
        maxSpreadPctOfTarget: s.risk.maxSpreadPctOfTarget,
      });
      if (!spread.ok) {
        await log("warn", "risk", `Pending order blocked by spread guard: ${symbol}`, {
          spreadPips: spread.spreadPips,
          maxAllowedPips: spread.maxAllowedPips,
        });
        return NextResponse.json(
          { error: spread.reason, blockedBy: "spread-guard", spreadPips: spread.spreadPips },
          { status: 403 }
        );
      }
    }

    const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);

    // 3) Lots + stop distance
    let lots = body.lots && body.lots > 0 ? body.lots : 0;
    const pipSize = pair.digits === 3 ? 0.01 : pair.digits === 2 ? 0.1 : 0.0001;
    let sl = body.sl && body.sl > 0 ? body.sl : 0;
    let tp = body.tp && body.tp > 0 ? body.tp : 0;
    // Stop distance: from pending price to SL.
    const stopPips = body.stopPips && body.stopPips > 0
      ? body.stopPips
      : sl > 0
        ? Math.abs(price - sl) / pipSize
        : pair.maxSlPips;
    if (!lots) {
      lots = positionSize(account.equity, s.risk.riskPercent, stopPips, pair.pipValue);
    }
    lots = applyLadder(lots, risk.sizeMultiplier);
    if (lots <= 0) return NextResponse.json({ error: "Computed lot size is zero" }, { status: 400 });

    // 4) Pre-trade guard (with correlation warning)
    const guard = preTradeGuard(risk, s.risk, lots, stopPips, pair.pipValue, {
      positions,
      pairs: s.pairs,
      newSymbol: symbol,
      newSide: side,
    });
    if (!guard.ok) {
      await log("warn", "trade", `Pending order blocked by risk guard: ${symbol} ${ptype}`, { reason: guard.reason });
      return NextResponse.json({ error: guard.reason, warning: guard.warning ?? null }, { status: 403 });
    }

    // 5) Compute SL/TP using the pending price as reference.
    if (!sl) sl = side === "BUY" ? price - stopPips * pipSize : price + stopPips * pipSize;
    if (!tp) tp = side === "BUY" ? price + pair.targetPips * pipSize : price - pair.targetPips * pipSize;

    // Use tick only for sanity logging; refPrice is the pending price.
    void tickR;
    void tick;

    // 6) Place pending order via bridge.
    const r = await placePendingOrder(s.mt5BridgeUrl, {
      symbol,
      type: ptype,
      lots,
      price,
      sl,
      tp,
      expiration: expirationSec || undefined,
    });
    if (!r.ok || !r.data) {
      await log("error", "trade", `Pending order failed: ${symbol} ${ptype}`, { error: r.error });
      return NextResponse.json({ error: r.error ?? "pending order failed" }, { status: 502 });
    }
    const ticket = r.data.ticket;
    const fillPrice = r.data.price || price;

    // 7) Persist to PendingOrder table.
    //    On a ticket collision (retry, or a mock-bridge ticket counter reset),
    //    refresh the existing row instead of silently dropping the write.
    const rowData = {
      symbol,
      type: ptype,
      lots,
      price: fillPrice,
      sl,
      tp,
      expiration: expirationSec ? new Date(expirationSec * 1000) : null,
      status: "ACTIVE",
      strategy: body.strategy ?? null,
      aiProvider: body.aiProvider ?? null,
      aiModel: body.aiModel ?? null,
    };
    try {
      await db.pendingOrder.create({ data: { ticket, ...rowData } });
    } catch {
      await db.pendingOrder
        .update({ where: { ticket }, data: rowData })
        .catch(() => {
          // ignore — the bridge order is still placed and returned above
        });
    }

    await log("info", "trade", `Pending order placed: ${symbol} ${ptype} ${lots} @ ${fillPrice}`, { ticket, sl, tp });
    broadcast("pending-order", { type: "open", ticket, symbol, ptype, lots, price: fillPrice });

    return NextResponse.json({
      ok: true,
      ticket,
      price: fillPrice,
      lots,
      sl,
      tp,
      type: ptype,
      symbol,
      warning: guard.warning ?? null,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

/** DELETE /api/mt5/pending-order?ticket=123 or body {ticket} — cancel a pending order. */
export async function DELETE(req: Request) {
  try {
    const url = new URL(req.url);
    const qTicket = url.searchParams.get("ticket");
    let ticket: number;
    if (qTicket) {
      ticket = Number(qTicket);
    } else {
      const body = (await req.json().catch(() => ({}))) as { ticket?: number };
      ticket = Number(body.ticket);
    }
    if (!Number.isFinite(ticket) || ticket <= 0) {
      return NextResponse.json({ error: "ticket required" }, { status: 400 });
    }
    const s = await getSettings();
    const r = await cancelPendingOrder(s.mt5BridgeUrl, ticket);
    if (!r.ok || !r.data) {
      await log("error", "trade", `Cancel pending (DELETE) failed for ticket ${ticket}`, { error: r.error });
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
    await log("info", "trade", `Pending order cancelled (DELETE): ${ticket}`, { ticket });
    broadcast("pending-order", { type: "cancel", ticket });
    return NextResponse.json({ ok: true, ticket, cancelled: r.data.cancelled });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
