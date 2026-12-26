import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { runBacktest } from "@/lib/backtest";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import type { StrategyId } from "@/types";

export const dynamic = "force-dynamic";

interface BacktestBody {
  strategy: StrategyId;
  symbol: string;
  startDate?: string;
  endDate?: string;
  initialCapital?: number;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as BacktestBody;
    const strategy = body.strategy;
    const symbol = (body.symbol || "").toUpperCase();
    if (!strategy || !symbol) {
      return NextResponse.json({ error: "strategy and symbol required" }, { status: 400 });
    }
    const s = await getSettings();
    const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol);
    if (!pair) return NextResponse.json({ error: `Symbol ${symbol} not configured` }, { status: 400 });
    const initialCapital = body.initialCapital && body.initialCapital > 0 ? body.initialCapital : 10000;
    const result = await runBacktest({
      strategy,
      symbol,
      startDate: body.startDate ? new Date(body.startDate) : undefined,
      endDate: body.endDate ? new Date(body.endDate) : undefined,
      initialCapital,
      pairs: s.pairs,
      riskConfig: s.risk,
      bridgeUrl: s.mt5BridgeUrl,
    });
    // Persist a Backtest row.
    try {
      await db.backtest.create({
        data: {
          strategy,
          symbol,
          startDate: body.startDate ? new Date(body.startDate) : new Date(0),
          endDate: body.endDate ? new Date(body.endDate) : new Date(),
          initialCapital,
          finalCapital: result.finalCapital,
          totalTrades: result.totalTrades,
          winRate: result.winRate * 100, // DB stores 0-100
          maxDrawdown: result.maxDrawdown,
          profitFactor: result.profitFactor,
          sharpeRatio: result.sharpeRatio ?? 0,
          equityCurve: JSON.stringify(result.equityCurve),
        },
      });
    } catch {
      // ignore
    }
    await log("info", "system", `Backtest ${strategy} ${symbol}: ${result.totalTrades} trades, win ${(result.winRate * 100).toFixed(1)}%`, { strategy, symbol, source: result.source });
    return NextResponse.json({ ok: true, ...result, source: result.source ?? "bridge" });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
