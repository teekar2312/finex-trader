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
import { Watchlist } from "@/components/trading/Watchlist";
import { LatencyCard } from "@/components/trading/LatencyCard";
import { KillSwitch } from "@/components/trading/KillSwitch";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { KillSwitchState, RiskStatus } from "@/types";

export function DashboardView() {
  const riskQ = useQuery<RiskStatus & { bridgeReachable: boolean; openPositions: number }>({
    queryKey: ["risk-status"],
    queryFn: async () => (await fetch("/api/risk/status")).json(),
    refetchInterval: 15000,
  });
  const r = riskQ.data;

  const killQ = useQuery<KillSwitchState>({
    queryKey: ["kill-switch"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/kill-switch");
        if (!res.ok) return { active: false };
        const data = (await res.json()) as Partial<KillSwitchState>;
        return { active: !!data.active };
      } catch {
        return { active: false };
      }
    },
    refetchInterval: 5000,
  });

  return (
    <div className="space-y-4">
      {/* Row 0: Watchlist (full width) */}
      <div className="dm-hide-minimal">
        <Watchlist />
      </div>

      {/* Row 0.5: Kill Switch banner (only when active) */}
      {killQ.data?.active && (
        <div className="rounded-md border-2 border-destructive bg-destructive text-white px-4 py-2 flex items-center justify-between animate-pulse">
          <span className="font-semibold">KILL SWITCH ACTIVE — all trading frozen</span>
          <span className="dm-text-sm opacity-90">Open positions remain. Go to dashboard bottom to release.</span>
        </div>
      )}

      {/* Row 1: stat cards (4) + Latency card → 2 rows on small, 5 on lg */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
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
        <div className="col-span-2 lg:col-span-1 dm-hide-minimal">
          <LatencyCard />
        </div>
      </div>

      {/* Row 2: Session clock full width */}
      <SessionClock />

      {/* Row 3: chart 2/3 + order form + AI 1/3 (minimal: chart only, full width) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 dm-compact-cols">
        <div className="lg:col-span-2">
          <ChartPanel height={380} />
        </div>
        <div className="space-y-4">
          <OrderForm />
          <AiSignalCard />
        </div>
      </div>

      {/* Row 4: positions 2/3 + news 1/3 (minimal: positions full width) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 dm-compact-cols">
        <div className="lg:col-span-2 space-y-4">
          <PositionTable compact />
        </div>
        <div className="space-y-4 dm-hide-minimal">
          <NewsCalendar limit={12} />
        </div>
      </div>

      {/* Row 5: risk + mt5 status (hidden in minimal — already in topbar & stat cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 dm-hide-minimal">
        <RiskPanel />
        <Mt5Status />
      </div>

      {/* Row 6: Kill Switch (full width, always visible at bottom of dashboard) */}
      <Card className="border-destructive/30">
        <CardContent className="dm-card">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="dm-text-lg font-semibold text-destructive">Kill Switch</div>
                <div className="dm-text-sm text-muted-foreground">
                  Emergency button. Hold 3 seconds to activate. When active, ALL trading is frozen across the app.
                </div>
              </div>
            </div>
            <KillSwitch />
          </div>
        </CardContent>
      </Card>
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
