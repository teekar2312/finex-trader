import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { AiPerformanceReport, AiPerformanceRow } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const signals = await db.signal.findMany({
      where: { outcome: { not: null } },
      select: {
        provider: true,
        model: true,
        strategy: true,
        outcome: true,
        confidence: true,
      },
    });
    // Group by (provider, model, strategy).
    const groups = new Map<string, { provider: string; model: string; strategy: string; total: number; wins: number; losses: number; confSum: number }>();
    for (const s of signals) {
      const key = `${s.provider}|${s.model}|${s.strategy}`;
      let g = groups.get(key);
      if (!g) {
        g = { provider: s.provider, model: s.model, strategy: s.strategy, total: 0, wins: 0, losses: 0, confSum: 0 };
        groups.set(key, g);
      }
      g.total++;
      g.confSum += s.confidence;
      if (s.outcome === "WIN") g.wins++;
      else if (s.outcome === "LOSS") g.losses++;
    }
    const rows: AiPerformanceRow[] = [];
    for (const g of groups.values()) {
      const winRate = g.total > 0 ? g.wins / g.total : 0; // 0-1
      const avgConfidence = g.total > 0 ? g.confSum / g.total : 0; // 0-100
      const predicted = avgConfidence / 100;
      const calibrationError = Math.round(Math.abs(predicted - winRate) * 1000) / 10;
      rows.push({
        provider: g.provider,
        model: g.model,
        strategy: g.strategy,
        total: g.total,
        wins: g.wins,
        losses: g.losses,
        winRate: Math.round(winRate * 1000) / 1000,
        avgConfidence: Math.round(avgConfidence * 10) / 10,
        calibrationError,
      });
    }
    // Sort by winRate desc with at least 5 samples preferred.
    rows.sort((a, b) => {
      const aSig = a.total >= 5 ? 1 : 0;
      const bSig = b.total >= 5 ? 1 : 0;
      if (aSig !== bSig) return bSig - aSig;
      if (b.winRate !== a.winRate) return b.winRate - a.winRate;
      return (a.calibrationError ?? 0) - (b.calibrationError ?? 0);
    });
    const bestModel = rows[0] ?? null;
    // `bestThisWeek` is the field the UI banner reads; keep `bestModel` for
    // backward compatibility with older clients/tests.
    const report: AiPerformanceReport = { rows, bestModel, bestThisWeek: bestModel };
    return NextResponse.json({ ok: true, ...report });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
