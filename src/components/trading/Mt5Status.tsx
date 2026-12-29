"use client";

import { useMt5Status } from "@/hooks/useMt5Status";
import { useQuery } from "@tanstack/react-query";
import { Rocket, Wifi, WifiOff, AlertTriangle, CheckCircle2, Activity, Timer, Clock } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { BridgeHealth, LatencySummary } from "@/types";

interface AccountData {
  account: {
    login: number;
    name: string;
    server: string;
    currency: string;
    leverage: number;
    balance: number;
    equity: number;
    margin: number;
    freeMargin: number;
    marginLevel: number | null;
    profit: number;
  } | null;
  reachable: boolean;
  error?: string;
}

interface SchedulerData {
  started: boolean;
  enabled: boolean;
  jobs: { name: string; intervalMs: number; lastRunAt: number | null; lastError: string | null; runs: number; errors: number; running: boolean }[];
}

export function Mt5Status() {
  const { data: mt5, refetch } = useMt5Status();
  const schedQ = useQuery<SchedulerData>({
    queryKey: ["scheduler-status"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/scheduler/status");
        if (!r.ok) return { started: false, enabled: false, jobs: [] };
        return (await r.json()) as SchedulerData;
      } catch {
        return { started: false, enabled: false, jobs: [] };
      }
    },
    refetchInterval: 30000,
  });
  const accountQ = useQuery<AccountData>({
    queryKey: ["mt5-account"],
    queryFn: async () => {
      const res = await fetch("/api/mt5/account");
      return (await res.json()) as AccountData;
    },
    refetchInterval: 20000,
  });
  const bridgeQ = useQuery<BridgeHealth>({
    queryKey: ["bridge-health"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/bridge/health");
        if (!r.ok) return { status: "disconnected" as const };
        return (await r.json()) as BridgeHealth;
      } catch {
        return { status: "disconnected" as const };
      }
    },
    refetchInterval: 5000,
  });
  const latQ = useQuery<LatencySummary>({
    queryKey: ["stats-latency"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/stats/latency");
        if (!r.ok) return { avgLatencyMs: 0, avgSlippagePips: 0, successRate: 1, bridgeUptimePct: 1 };
        return (await r.json()) as LatencySummary;
      } catch {
        return { avgLatencyMs: 0, avgSlippagePips: 0, successRate: 1, bridgeUptimePct: 1 };
      }
    },
    refetchInterval: 5000,
  });

  const launch = async () => {
    const t = toast.loading("Launching MT5 via bridge...");
    try {
      const res = await fetch("/api/mt5/launch", { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        toast.success("MT5 launched" + (data.connected ? " & connected" : " - waiting for connection"), { id: t });
      } else {
        toast.error(data.error || "Launch failed", { id: t });
      }
      refetch();
      accountQ.refetch();
    } catch {
      toast.error("Bridge unreachable. Start the Python bridge on Windows first.", { id: t });
    }
  };

  const a = accountQ.data?.account;
  const connected = !!mt5?.connected;
  const bh = bridgeQ.data;
  const status = bh?.status ?? (connected ? "connected" : mt5?.reachable ? "reconnecting" : "disconnected");
  const uptime = bh?.uptimePct ?? latQ.data?.bridgeUptimePct ?? 0;
  const latency = bh?.avgLatencyMs ?? latQ.data?.avgLatencyMs ?? 0;
  const slippage = bh?.avgSlippagePips ?? latQ.data?.avgSlippagePips ?? 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg">MT5 & Bridge Health</CardTitle>
          <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40">
            REAL ACCOUNT
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Status row */}
        <div className="flex items-center gap-2 dm-text-sm">
          {status === "connected" ? (
            <Wifi className="h-4 w-4 text-success" />
          ) : status === "reconnecting" ? (
            <AlertTriangle className="h-4 w-4 text-warning" />
          ) : (
            <WifiOff className="h-4 w-4 text-destructive" />
          )}
          <span className={cn(
            "font-medium",
            status === "connected" ? "text-success" : status === "reconnecting" ? "text-warning" : "text-destructive"
          )}>
            {status === "connected"
              ? `Connected ${(uptime * 100).toFixed(1)}% · ${latency.toFixed(0)}ms · ${slippage.toFixed(2)} pip slip`
              : status === "reconnecting"
              ? `Reconnecting${bh?.retryInSec ? ` (retry in ${bh.retryInSec}s)` : ""}`
              : "Disconnected"}
          </span>
        </div>

        {/* Internal scheduler row: proves the safety loop is alive */}
        {(() => {
          const sched = schedQ.data;
          const core = sched?.jobs.find((j) => j.name === "close-check");
          const healthy = !!(sched?.started && sched?.enabled && core?.lastRunAt);
          const lastAgo = core?.lastRunAt ? Math.max(0, Math.round((Date.now() - core.lastRunAt) / 1000)) : null;
          const failing = sched?.jobs.some((j) => j.lastError && j.errors > 0);
          return (
            <div className="flex items-center gap-2 dm-text-sm border-t border-border pt-2">
              <Clock className={cn("h-4 w-4", healthy ? "text-success" : "text-destructive")} />
              <span className={cn("font-medium", healthy ? "text-success" : "text-destructive")}>
                {healthy
                  ? `Scheduler aktif · close-check ${lastAgo !== null ? `${lastAgo}s lalu` : ""}`
                  : sched?.started
                    ? "Scheduler paused (Settings)"
                    : "Scheduler tidak berjalan"}
              </span>
              {failing && (
                <Badge variant="outline" className="dm-text-xs border-warning/40 text-warning">
                  {sched?.jobs.filter((j) => j.lastError).length} job error
                </Badge>
              )}
              <span className="ml-auto dm-text-xs text-muted-foreground" title={sched?.jobs.map((j) => `${j.name}: ${j.runs} runs${j.lastError ? ` (err: ${j.lastError})` : ""}`).join(" · ")}>
                {sched?.jobs.length ?? 0} job otomatis
              </span>
            </div>
          );
        })()}

        {/* Health metrics */}
        <div className="grid grid-cols-3 gap-2 dm-text-sm">
          <Metric icon={<Activity className="h-3 w-3" />} label="Uptime" value={`${(uptime * 100).toFixed(1)}%`} tone={uptime >= 0.99 ? "ok" : uptime >= 0.9 ? "warn" : "bad"} />
          <Metric icon={<Timer className="h-3 w-3" />} label="Latency" value={latency > 0 ? `${latency.toFixed(0)}ms` : "—"} tone={latency < 200 ? "ok" : latency < 500 ? "warn" : "bad"} />
          <Metric icon={<AlertTriangle className="h-3 w-3" />} label="Slippage" value={slippage > 0 ? `${slippage.toFixed(2)}pip` : "—"} tone={slippage < 1 ? "ok" : "warn"} />
        </div>

        {/* Account details */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 dm-text-sm">
          <Row label="Login" value={a ? String(a.login) : "—"} />
          <Row label="Server" value={a?.server ?? mt5?.server ?? "Finex-indo"} />
          <Row label="Leverage" value={a ? `1:${a.leverage}` : "—"} />
          <Row label="Currency" value={a?.currency ?? "USD"} />
          <Row label="Balance" value={fmt(a?.balance)} />
          <Row label="Equity" value={fmt(a?.equity)} />
          <Row label="Margin" value={fmt(a?.margin)} />
          <Row label="Free Margin" value={fmt(a?.freeMargin)} />
        </div>

        {a && a.profit !== 0 && (
          <div className="flex items-center justify-between dm-text-sm border-t border-border pt-2">
            <span className="text-muted-foreground">Floating P&L</span>
            <span className={cn("font-mono font-medium", a.profit >= 0 ? "text-success" : "text-destructive")}>
              {a.profit >= 0 ? "+" : ""}{a.profit.toFixed(2)} {a.currency}
            </span>
          </div>
        )}

        <Button onClick={launch} className="w-full" variant={connected ? "outline" : "default"}>
          <Rocket className="h-4 w-4 mr-2" />
          {connected ? "Reconnect MT5" : "Launch & Connect MT5"}
        </Button>

        {!mt5?.reachable && (
          <p className="dm-text-sm text-muted-foreground leading-snug">
            <CheckCircle2 className="inline h-3 w-3 mr-1 text-muted-foreground" />
            Run the Python bridge (<code className="font-mono">bridge/start_bridge.bat</code>) on the Windows machine running MetaTrader 5.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Metric({ icon, label, value, tone = "neutral" }: { icon: React.ReactNode; label: string; value: string; tone?: "ok" | "bad" | "warn" | "neutral" }) {
  const color = tone === "ok" ? "text-success" : tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5">
      <div className="text-muted-foreground flex items-center gap-1">{icon}{label}</div>
      <div className={cn("font-mono font-medium", color)}>{value}</div>
    </div>
  );
}

function fmt(v?: number | null): string {
  if (v === null || v === undefined) return "—";
  return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono text-right truncate">{value}</span>
    </>
  );
}
