import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { monteCarlo } from "@/lib/monte-carlo";
import { withErrorTracking } from "@/lib/error-tracking";
import type { MonteCarloResult } from "@/types";

export const dynamic = "force-dynamic";

/**
 * Monte Carlo risk-of-ruin from REAL trade history.
 *
 * The per-trade win/loss magnitude is expressed as % of equity at entry
 * (approximated as profit / equity-at-trade — we use the account's current
 * equity as a stable denominator and cap outliers at 5%).
 *
 * GET  ?trades=100&sims=5000&ruin=-20 — run from history
 * POST { winRate, avgWinPct, avgLossPct, trades, sims, ruin } — custom scenario
 */
export const GET = withErrorTracking(async (req: Request) => {
  const url = new URL(req.url);
  const tradesPerSim = Math.min(500, Math.max(10, Number(url.searchParams.get("trades") || "100")));
  const sims = Math.min(20000, Math.max(100, Number(url.searchParams.get("sims") || "5000")));
  const ruin = Math.min(-1, Number(url.searchParams.get("ruin") || "-20"));

  const trades = await db.trade.findMany({
    where: { status: "CLOSED", profit: { not: null } },
    orderBy: { closeTime: "desc" },
    take: 300,
  });
  if (trades.length < 5) {
    return NextResponse.json(
      { error: "Need at least 5 closed trades for a meaningful simulation", samples: trades.length },
      { status: 400 }
    );
  }

  // Denominator: average account equity proxy from recent trade sizes.
  const eq = Math.max(100, trades.reduce((s, t) => s + t.lots * 100000 * 0.001, 0) / trades.length * 100);
  const pcts = trades.map((t) => Math.max(-5, Math.min(5, ((t.profit ?? 0) / eq) * 100)));
  const wins = pcts.filter((p) => p > 0);
  const losses = pcts.filter((p) => p < 0);
  const winRate = wins.length / pcts.length;
  const avgWinPct = wins.length ? wins.reduce((s, p) => s + p, 0) / wins.length : 0;
  const avgLossPct = losses.length ? Math.abs(losses.reduce((s, p) => s + p, 0) / losses.length) : 0;

  const result = monteCarlo({
    winRate,
    avgWinPct,
    avgLossPct,
    tradesPerSim,
    simulations: sims,
    ruinThresholdPct: ruin,
  });
  return NextResponse.json({ ok: true, result, samples: trades.length } as {
    ok: boolean;
    result: MonteCarloResult;
    samples: number;
  });
});

export const POST = withErrorTracking(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as {
    winRate?: number;
    avgWinPct?: number;
    avgLossPct?: number;
    trades?: number;
    sims?: number;
    ruin?: number;
  };
  const winRate = Math.min(1, Math.max(0, Number(body.winRate ?? 0.5)));
  const avgWinPct = Math.max(0, Number(body.avgWinPct ?? 0.5));
  const avgLossPct = Math.max(0, Number(body.avgLossPct ?? 0.5));
  const result = monteCarlo({
    winRate,
    avgWinPct,
    avgLossPct,
    tradesPerSim: body.trades ?? 100,
    simulations: body.sims ?? 5000,
    ruinThresholdPct: body.ruin ?? -20,
  });
  return NextResponse.json({ ok: true, result, samples: 0 });
});
