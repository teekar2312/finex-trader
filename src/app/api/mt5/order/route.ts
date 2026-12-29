import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getAccount, getPositions, getTick, getCandles, sendOrder, MAGIC_NUMBER } from "@/lib/mt5-client";
import { getSessionState } from "@/lib/sessions";
import { computeRiskStatus, positionSize, applyLadder, preTradeGuard } from "@/lib/risk";
import { checkSpread, pipSizeForDigits } from "@/lib/spread-guard";
import { dynamicStops } from "@/lib/atr";
import { checkNewsBlackout } from "@/lib/news-blackout";
import { checkStrategyCooldown } from "@/lib/strategy-guard";
import { isKillSwitchActive } from "@/lib/kill-switch";
import { hasPin, verifyPin } from "@/lib/pin";
import { checkRateLimit } from "@/lib/rate-limit";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { notify } from "@/lib/notifications";
import { db } from "@/lib/db";
import { withErrorTracking } from "@/lib/error-tracking";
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
  pin?: string;
}

export const POST = withErrorTracking(async (req: Request) => {
  const requestStart = Date.now();
  const body = (await req.json().catch(() => ({}))) as OrderBody;
  const symbol = (body.symbol || "").toUpperCase();
  const side: OrderSide = body.type === "SELL" ? "SELL" : "BUY";
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });

  // 0) Kill switch — must be the very first check.
  if (await isKillSwitchActive()) {
    return NextResponse.json({ error: "Kill switch is active. Trading disabled." }, { status: 403 });
  }

  // 0b) Rate limit — global and per-symbol.
  if (!(await checkRateLimit("order:global", 10))) {
    return NextResponse.json({ error: "Rate limit: max 10 orders/min" }, { status: 429 });
  }
  if (!(await checkRateLimit(`order:${symbol}`, 5))) {
    return NextResponse.json({ error: `Rate limit: max 5 ${symbol} orders/min` }, { status: 429 });
  }

  const s = await getSettings();
  const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol);
  if (!pair) return NextResponse.json({ error: `Symbol ${symbol} not configured` }, { status: 400 });

  // 0c) PIN check (manual + semi-auto only — full-auto bypasses since AI can't have a PIN).
  const fullAuto = body.mode === "full-auto";
  if (!fullAuto && await hasPin()) {
    if (!(await verifyPin(body.pin ?? ""))) {
      return NextResponse.json({ error: "PIN required or incorrect" }, { status: 403 });
    }
  }

  // 1) Session guard (respect user-enabled sessions AND overlaps)
  const session = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
  if (!session.tradingAllowed && !(fullAuto && body.bypassSession)) {
    await log("warn", "trade", `Order blocked by session: ${symbol} ${side}`, { reason: session.blockReason });
    return NextResponse.json({ error: `Trading blocked: ${session.blockReason}` }, { status: 403 });
  }

  // 1b) Strategy cooldown: park a strategy after N consecutive losses today.
  if (s.risk.strategyCooldownEnabled !== false && body.strategy) {
    const cooldown = await checkStrategyCooldown(
      body.strategy,
      s.risk.strategyMaxConsecutiveLosses ?? 3
    );
    if (cooldown.blocked) {
      await log("warn", "strategy", `Order blocked by strategy cooldown: ${symbol} ${side}`, {
        strategy: body.strategy,
        consecutiveLosses: cooldown.consecutiveLosses,
      });
      return NextResponse.json(
        { error: cooldown.reason, blockedBy: "strategy-cooldown" },
        { status: 403 }
      );
    }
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

  // 2b) News blackout per-pair: block entries near high-impact releases
  //     affecting the pair's currencies (news-only strategy is exempt).
  if (s.risk.newsBlackoutEnabled !== false) {
    const blackout = await checkNewsBlackout(symbol, {
      beforeMin: s.risk.newsBlackoutBeforeMin ?? 30,
      afterMin: s.risk.newsBlackoutAfterMin ?? 2,
      exempt: body.strategy === "news-only",
    });
    if (blackout.blocked) {
      await log("warn", "news", `Order blocked by news blackout: ${symbol} ${side}`, { reason: blackout.reason });
      return NextResponse.json({ error: blackout.reason, blockedBy: "news-blackout" }, { status: 403 });
    }
  }

  // 2c) Spread guard: reject entries when the spread eats too much of the target.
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
      await log("warn", "risk", `Order blocked by spread guard: ${symbol}`, {
        spreadPips: spread.spreadPips,
        maxAllowedPips: spread.maxAllowedPips,
      });
      return NextResponse.json(
        { error: spread.reason, blockedBy: "spread-guard", spreadPips: spread.spreadPips, maxSpreadPips: spread.maxAllowedPips },
        { status: 403 }
      );
    }
  }

  const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);

  // 3) Determine lots: explicit > computed from risk.
  //    Stop distance: ATR-based dynamic SL/TP when enabled, else fixed pips.
  const pipSize = pipSizeForDigits(pair.digits);
  let stopPips = body.stopPips && body.stopPips > 0 ? body.stopPips : pair.maxSlPips;
  let targetPips = pair.targetPips;
  let atrInfo: { slPips: number; tpPips: number; atrPips: number } | null = null;
  if (s.risk.atrSlEnabled && !body.sl) {
    const candR = await getCandles(s.mt5BridgeUrl, symbol, "M15", 60);
    if (candR.ok && candR.data && candR.data.length >= 10) {
      atrInfo = dynamicStops({
        candles: candR.data,
        atrPeriod: s.risk.atrPeriod ?? 14,
        atrSlMultiplier: s.risk.atrSlMultiplier ?? 1.5,
        atrTpMultiplier: s.risk.atrTpMultiplier ?? 1.0,
        pipSize,
        maxSlPips: pair.maxSlPips,
        targetPips: pair.targetPips,
      });
      stopPips = atrInfo.slPips;
      targetPips = atrInfo.tpPips;
    }
  }
  let lots = body.lots && body.lots > 0 ? body.lots : 0;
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
    await log("warn", "trade", `Order blocked by risk guard: ${symbol} ${side}`, { reason: guard.reason });
    return NextResponse.json({ error: guard.reason, warning: guard.warning ?? null }, { status: 403 });
  }

  // 5) Compute SL/TP price using the latest tick (or midpoint)
  // pipSize: forex 5-digit = 0.0001; JPY 3-digit = 0.01; Gold 2-digit = 0.1
  const refPrice = tick ? (side === "BUY" ? tick.ask : tick.bid) : (positions.find((p) => p.symbol === symbol)?.openPrice ?? 0);
  if (!refPrice || refPrice <= 0) {
    return NextResponse.json({ error: "Cannot determine entry price: no live tick available" }, { status: 502 });
  }
  const entryGuess = refPrice;
  const requestedPrice = side === "BUY" ? (tick?.ask ?? refPrice) : (tick?.bid ?? refPrice);
  let sl = body.sl && body.sl > 0 ? body.sl : 0;
  let tp = body.tp && body.tp > 0 ? body.tp : 0;
  if (!sl) sl = side === "BUY" ? entryGuess - stopPips * pipSize : entryGuess + stopPips * pipSize;
  if (!tp) tp = side === "BUY" ? entryGuess + targetPips * pipSize : entryGuess - targetPips * pipSize;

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
  const latencyMs = Date.now() - requestStart;

  // Compute slippage (signed: positive = unfavorable for BUY).
  const ticket = orderR.ok && orderR.data ? orderR.data.ticket : 0;
  const openPrice = orderR.ok && orderR.data ? orderR.data.price : 0;
  const slippagePips = openPrice > 0 && requestedPrice > 0
    ? (side === "BUY" ? (openPrice - requestedPrice) : (requestedPrice - openPrice)) / pipSize
    : 0;

  // Persist LatencyStat (best-effort).
  try {
    await db.latencyStat.create({
      data: {
        endpoint: "/mt5/order",
        latencyMs,
        slippagePips: Math.round(slippagePips * 100) / 100,
        success: orderR.ok,
      },
    });
  } catch {
    // ignore
  }

  if (!orderR.ok || !orderR.data) {
    await log("error", "trade", `Order send failed: ${symbol} ${side} ${lots}`, { error: orderR.error, latencyMs });
    return NextResponse.json({ error: orderR.error ?? "Order send failed", latencyMs }, { status: 502 });
  }

  // 7) Persist trade row (with slippage + latency)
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
        slippagePips: Math.round(slippagePips * 100) / 100,
        requestLatencyMs: latencyMs,
      },
    });
  } catch {
    // ticket may already exist on retry; ignore
  }

  await log("info", "trade", `Order opened: ${symbol} ${side} ${lots} lots @ ${openPrice}`, { ticket, sl, tp, latencyMs, slippagePips });
  broadcast("position", { type: "open", ticket, symbol, side, lots, openPrice });

  // Telegram notification (best-effort).
  try {
    await notify(
      "order_open",
      `*Order opened*\n${symbol} ${side} ${lots} lots @ ${openPrice}\nSL ${sl} / TP ${tp}\nLatency: ${latencyMs}ms, slippage ${slippagePips.toFixed(1)}p${guard.warning ? `\nWarning: ${guard.warning}` : ""}`
    );
  } catch {
    // ignore
  }

  return NextResponse.json({
    ok: true,
    ticket,
    openPrice,
    lots,
    sl,
    tp,
    side,
    symbol,
    latencyMs,
    slippagePips: Math.round(slippagePips * 100) / 100,
    riskPercentUsed: (stopPips * pair.pipValue * lots / Math.max(account.equity, 1)) * 100,
    stopPips,
    targetPips,
    atr: atrInfo,
    warning: guard.warning ?? null,
  });
});
