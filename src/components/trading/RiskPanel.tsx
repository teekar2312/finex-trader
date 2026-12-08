"use client";

import { useQuery } from "@tanstack/react-query";
import { TrendingDown, TrendingUp, ShieldAlert, Gauge } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { RiskStatus } from "@/types";

export function RiskPanel() {
  const q = useQuery<RiskStatus & { bridgeReachable: boolean; openPositions: number }>({
    queryKey: ["risk-status"],
    queryFn: async () => {
      const res = await fetch("/api/risk/status");
      return (await res.json()) as RiskStatus & { bridgeReachable: boolean; openPositions: number };
    },
    refetchInterval: 15000,
  });
  const r = q.data;

  const dailyPct = r?.dailyPnlPct ?? 0;
  const weeklyPct = r?.weeklyPnlPct ?? 0;
  const openRisk = r?.openRiskPct ?? 0;
  const lev = r?.leverageUsed ?? 0;
  const maxLev = r?.maxLeverage ?? 5;
  const marginUsage = r?.marginUsagePct ?? 0;
  const maxMargin = r?.maxMarginUsagePct ?? 30;
  const dd = r?.drawdownFromPeakPct ?? 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-primary" />
            Manajemen Risiko
          </CardTitle>
          {(r?.dailyBlocked || r?.weeklyBlocked) && (
            <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40">
              BLOCKED
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Stat
            label="Equity"
            value={r ? r.equity.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}
            icon={<Gauge className="h-3.5 w-3.5" />}
          />
          <Stat
            label="Open Risk"
            value={`${openRisk.toFixed(2)}%`}
            sub={`/ ${r?.maxAggregateRiskPct ?? 4}%`}
            tone={openRisk > (r?.maxAggregateRiskPct ?? 4) * 0.8 ? "warn" : "ok"}
          />
          <Stat
            label="Daily P&L"
            value={`${dailyPct >= 0 ? "+" : ""}${dailyPct.toFixed(2)}%`}
            icon={dailyPct >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
            tone={dailyPct < 0 ? "bad" : "ok"}
            sub={`stop -${r?.dailyStopPct ?? 2}%`}
          />
          <Stat
            label="Weekly P&L"
            value={`${weeklyPct >= 0 ? "+" : ""}${weeklyPct.toFixed(2)}%`}
            tone={weeklyPct < 0 ? "bad" : "ok"}
            sub={`stop -${r?.weeklyStopPct ?? 5}%`}
          />
        </div>

        <div className="space-y-2">
          <Meter label="Leverage used" value={lev} max={maxLev} suffix="x" />
          <Meter label="Margin usage" value={marginUsage} max={maxMargin} suffix="%" />
          <Meter label="Drawdown from peak" value={Math.abs(dd)} max={Math.abs(r?.ddMinPct ?? 10)} suffix="%" inverted />
        </div>

        {r && r.sizeMultiplier < 1 && (
          <div className="rounded-md bg-warning/10 border border-warning/30 px-3 py-2 dm-text-sm text-warning flex items-center gap-2">
            <ShieldAlert className="h-4 w-4" />
            Drawdown ladder active: size multiplier {r.sizeMultiplier}x
          </div>
        )}

        <div className="flex items-center justify-between dm-text-sm border-t border-border pt-2">
          <span className="text-muted-foreground">Risk per trade</span>
          <span className="font-mono">{r?.riskPercent ?? 0.5}%</span>
        </div>
      </CardContent>
    </Card>
  );
}

function Stat({
  label,
  value,
  sub,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
  tone?: "ok" | "bad" | "warn" | "neutral";
}) {
  const color = tone === "ok" ? "text-success" : tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-muted/30 px-3 py-2">
      <div className="dm-text-sm text-muted-foreground flex items-center gap-1">{icon}{label}</div>
      <div className={cn("font-mono dm-text-lg font-semibold", color)}>{value}</div>
      {sub && <div className="dm-text-sm text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Meter({
  label,
  value,
  max,
  suffix,
  inverted = false,
}: {
  label: string;
  value: number;
  max: number;
  suffix: string;
  inverted?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const danger = inverted ? value >= Math.abs(max) * 0.8 : pct >= 80;
  return (
    <div>
      <div className="flex justify-between dm-text-sm mb-1">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn("font-mono", danger ? "text-destructive" : "")}>
          {value.toFixed(1)}{suffix} / {max}{suffix}
        </span>
      </div>
      <Progress value={pct} className={cn("h-1.5", danger && "[&>div]:bg-destructive")} />
    </div>
  );
}
