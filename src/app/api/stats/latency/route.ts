import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getBridgeHealth } from "@/lib/bridge-health";
import type { LatencySummary } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const now = Date.now();
    const dAgo = new Date(now - 24 * 60 * 60 * 1000);
    const rows = await db.latencyStat.findMany({
      where: { timestamp: { gte: dAgo } },
      orderBy: { timestamp: "desc" },
      take: 1000,
    });
    const n = rows.length;
    const avgLatencyMs = n > 0 ? rows.reduce((s, r) => s + r.latencyMs, 0) / n : 0;
    // p95 latency
    const sorted = [...rows].map((r) => r.latencyMs).sort((a, b) => a - b);
    const p95LatencyMs = n > 0 ? sorted[Math.floor(n * 0.95)] : 0;
    const slipRows = rows.filter((r) => r.slippagePips != null);
    const avgSlippagePips = slipRows.length > 0
      ? slipRows.reduce((s, r) => s + (r.slippagePips ?? 0), 0) / slipRows.length
      : 0;
    const succ = rows.filter((r) => r.success).length;
    const successRate = n > 0 ? succ / n : 0;
    const bridge = getBridgeHealth();
    const summary: LatencySummary = {
      avgLatencyMs: Math.round(avgLatencyMs * 10) / 10,
      p95LatencyMs: Math.round(p95LatencyMs * 10) / 10,
      avgSlippagePips: Math.round(avgSlippagePips * 100) / 100,
      successRate: Math.round(successRate * 1000) / 1000,
      bridgeUptimePct: bridge.uptimePct ?? 0,
      samples: n,
      recent: rows.slice(0, 50).map((r) => ({
        timestamp: r.timestamp.toISOString(),
        endpoint: r.endpoint,
        latencyMs: r.latencyMs,
        slippagePips: r.slippagePips ?? undefined,
        success: r.success,
      })),
    };
    return NextResponse.json({ ok: true, ...summary, bridge });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
