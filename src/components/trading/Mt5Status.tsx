"use client";

import { useMt5Status } from "@/hooks/useMt5Status";
import { useQuery } from "@tanstack/react-query";
import { Rocket, Wifi, WifiOff, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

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

export function Mt5Status() {
  const { data: mt5, refetch } = useMt5Status();
  const accountQ = useQuery<AccountData>({
    queryKey: ["mt5-account"],
    queryFn: async () => {
      const res = await fetch("/api/mt5/account");
      return (await res.json()) as AccountData;
    },
    refetchInterval: 20000,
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

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg">MT5 Connection</CardTitle>
          <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40">
            REAL ACCOUNT
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2 dm-text-sm">
          {connected ? (
            <Wifi className="h-4 w-4 text-success" />
          ) : mt5?.reachable ? (
            <AlertTriangle className="h-4 w-4 text-warning" />
          ) : (
            <WifiOff className="h-4 w-4 text-destructive" />
          )}
          <span className={cn(connected ? "text-success" : mt5?.reachable ? "text-warning" : "text-destructive", "font-medium")}>
            {connected ? "Connected" : mt5?.reachable ? "Bridge up - MT5 not connected" : "Bridge unreachable"}
          </span>
        </div>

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
