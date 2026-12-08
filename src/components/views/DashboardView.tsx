"use client";

import { useQuery } from "@tanstack/react-query";
import { Wallet, TrendingUp, ShieldAlert, Gauge } from "lucide-react";
import { SessionClock } from "@/components/trading/SessionClock";
import { Mt5Status } from "@/components/trading/Mt5Status";
import { RiskPanel } from "@/components/trading/RiskPanel";
import { PositionTable } from "@/components/trading/PositionTable";
import { OrderForm } from "@/components/trading/OrderForm";
import { ChartPanel } from "@/components/trading/ChartPanel";
import { AiSignalCard } from "@/components/trading/AiSignalCard";
import { NewsCalendar } from "@/components/trading/NewsCalendar";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { RiskStatus } from "@/types";

export function DashboardView() {
  const riskQ = useQuery<RiskStatus & { bridgeReachable: boolean; openPositions: number }>({
    queryKey: ["risk-status"],
    queryFn: async () => (await fetch("/api/risk/status")).json(),
    refetchInterval: 15000,
  });
  const r = riskQ.data;

  return (
    <div className="space-y-4">
      {/* Row 1: stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Wallet className="h-4 w-4" />}
          label="Equity"
          value={r ? r.equity.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}
          sub={r ? `${r.openPositions} open` : "loading"}
        />
        <StatCard
          icon={<TrendingUp className="h-4 w-4" />}
          label="Daily P&L"
          value={r ? `${r.dailyPnlPct >= 0 ? "+" : ""}${r.dailyPnlPct.toFixed(2)}%` : "—"}
          tone={r && r.dailyPnlPct < 0 ? "bad" : "ok"}
          sub={`stop -${r?.dailyStopPct ?? 2}%`}
        />
        <StatCard
          icon={<ShieldAlert className="h-4 w-4" />}
          label="Open Risk"
          value={r ? `${r.openRiskPct.toFixed(2)}%` : "—"}
          tone={r && r.openRiskPct > (r.maxAggregateRiskPct === 0 ? 4 : r.maxAggregateRiskPct) * 0.8 ? "warn" : "neutral"}
          sub={`max ${r?.maxAggregateRiskPct ?? 4}%`}
        />
        <StatCard
          icon={<Gauge className="h-4 w-4" />}
          label="Leverage"
          value={r ? `${r.leverageUsed.toFixed(1)}x` : "—"}
          tone={r && r.leverageUsed > r.maxLeverage ? "bad" : "neutral"}
          sub={`max ${r?.maxLeverage ?? 5}x`}
        />
      </div>

      {/* Session clock full width */}
      <SessionClock />

      {/* Row 2: chart 2/3 + order form + AI 1/3 (minimal: chart only, full width) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 dm-compact-cols">
        <div className="lg:col-span-2">
          <ChartPanel height={380} />
        </div>
        <div className="space-y-4">
          <OrderForm />
          <AiSignalCard />
        </div>
      </div>

      {/* Row 3: positions 2/3 + news 1/3 (minimal: positions full width) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 dm-compact-cols">
        <div className="lg:col-span-2">
          <PositionTable compact />
        </div>
        <div className="space-y-4 dm-hide-minimal">
          <NewsCalendar limit={12} />
        </div>
      </div>

      {/* Row 4: risk + mt5 status (hidden in minimal — already in topbar & stat cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 dm-hide-minimal">
        <RiskPanel />
        <Mt5Status />
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
  tone = "neutral",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  tone?: "ok" | "bad" | "warn" | "neutral";
}) {
  const color = tone === "ok" ? "text-success" : tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <Card>
      <CardContent className="dm-card flex flex-col gap-1">
        <div className="flex items-center gap-2 dm-text-sm text-muted-foreground">
          {icon}<span>{label}</span>
        </div>
        <div className={cn("font-mono dm-text-xl font-semibold", color)}>{value}</div>
        {sub && <div className="dm-text-sm text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}
