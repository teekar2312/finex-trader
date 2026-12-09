"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, Zap, TrendingUp, Server } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LatencySummary } from "@/types";

export function LatencyCard() {
  const q = useQuery<LatencySummary>({
    queryKey: ["stats-latency"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/stats/latency");
        if (!r.ok) return emptySummary();
        return (await r.json()) as LatencySummary;
      } catch {
        return emptySummary();
      }
    },
    refetchInterval: 5000,
  });
  const s = q.data ?? emptySummary();

  const latencyTone =
    s.avgLatencyMs < 200 ? "ok" :
    s.avgLatencyMs < 500 ? "warn" : "bad";
  const latencyColor =
    latencyTone === "ok" ? "text-success" :
    latencyTone === "warn" ? "text-warning" : "text-destructive";

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="dm-text-lg flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" /> Latency & Slippage
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          <Stat
            icon={<Zap className="h-3.5 w-3.5" />}
            label="Avg latency"
            value={s.avgLatencyMs > 0 ? `${s.avgLatencyMs.toFixed(0)} ms` : "—"}
            tone={latencyTone}
          />
          <Stat
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            label="Avg slippage"
            value={s.avgSlippagePips > 0 ? `${s.avgSlippagePips.toFixed(2)} pip` : "—"}
            tone={s.avgSlippagePips > 1 ? "warn" : "ok"}
          />
          <Stat
            icon={<Activity className="h-3.5 w-3.5" />}
            label="Success rate"
            value={s.samples && s.samples > 0 ? `${(s.successRate * 100).toFixed(1)}%` : "—"}
            tone={s.successRate >= 0.95 ? "ok" : s.successRate >= 0.8 ? "warn" : "bad"}
          />
          <Stat
            icon={<Server className="h-3.5 w-3.5" />}
            label="Bridge uptime"
            value={`${(s.bridgeUptimePct * 100).toFixed(1)}%`}
            tone={s.bridgeUptimePct >= 0.99 ? "ok" : s.bridgeUptimePct >= 0.9 ? "warn" : "bad"}
          />
        </div>
        {s.samples != null && s.samples > 0 && (
          <p className="dm-text-sm text-muted-foreground mt-2">
            Based on {s.samples} recent executions.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function emptySummary(): LatencySummary {
  return {
    avgLatencyMs: 0,
    avgSlippagePips: 0,
    successRate: 1,
    bridgeUptimePct: 1,
    samples: 0,
  };
}

function Stat({
  icon,
  label,
  value,
  tone = "neutral",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: "ok" | "bad" | "warn" | "neutral";
}) {
  const color = tone === "ok" ? "text-success" : tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-muted/30 px-3 py-2">
      <div className="dm-text-sm text-muted-foreground flex items-center gap-1">{icon}{label}</div>
      <div className={cn("font-mono dm-text-lg font-semibold", color)}>{value}</div>
    </div>
  );
}
