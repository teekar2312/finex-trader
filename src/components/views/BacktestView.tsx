"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Play, Loader2, FlaskConical, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { BacktestResult, Settings } from "@/types";

export function BacktestView() {
  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const pairs = settingsQ.data?.pairs ?? [];
  const strategies = settingsQ.data?.strategies ?? [];

  const [strategy, setStrategy] = useState("breakout15");
  const [symbol, setSymbol] = useState("XAUUSD");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [capital, setCapital] = useState("1000");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);

  const run = async () => {
    if (!start || !end) {
      toast.error("Select start and end dates");
      return;
    }
    setRunning(true);
    setResult(null);
    const t = toast.loading("Running backtest...");
    try {
      const res = await fetch("/api/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategy,
          symbol,
          startDate: start,
          endDate: end,
          initialCapital: Number(capital) || 1000,
        }),
      });
      const data = (await res.json()) as BacktestResult & { error?: string };
      if (data.error) {
        toast.error(data.error, { id: t });
      } else {
        toast.success(`Backtest complete: ${data.totalTrades} trades, ${(data.winRate * 100).toFixed(0)}% win rate`, { id: t });
        setResult(data);
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-primary" /> Backtest Configuration
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="space-y-1">
              <Label className="dm-text-sm">Strategy</Label>
              <Select value={strategy} onValueChange={setStrategy}>
                <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {strategies.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Symbol</Label>
              <Select value={symbol} onValueChange={setSymbol}>
                <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {pairs.map((p) => (
                    <SelectItem key={p.symbol} value={p.symbol}>{p.display}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Start date</Label>
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-9 dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">End date</Label>
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-9 dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Initial capital ($)</Label>
              <Input type="number" value={capital} onChange={(e) => setCapital(e.target.value)} className="h-9 dm-text-sm font-mono" />
            </div>
          </div>
          <Button onClick={run} disabled={running} className="mt-3">
            {running ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Play className="h-4 w-4 mr-2" />}
            {running ? "Running..." : "Run Backtest"}
          </Button>
        </CardContent>
      </Card>

      {result && (
        <>
          {/* Stat cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Stat label="Total Trades" value={String(result.totalTrades)} />
            <Stat label="Win Rate" value={`${(result.winRate * 100).toFixed(1)}%`} tone={result.winRate >= 0.5 ? "ok" : "bad"} />
            <Stat label="Max Drawdown" value={`${result.maxDrawdown.toFixed(2)}%`} tone="bad" />
            <Stat label="Profit Factor" value={result.profitFactor.toFixed(2)} tone={result.profitFactor >= 1.5 ? "ok" : "warn"} />
            <Stat label="Sharpe Ratio" value={result.sharpeRatio?.toFixed(2) ?? "—"} tone={(result.sharpeRatio ?? 0) >= 1 ? "ok" : "warn"} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Stat label="Initial Capital" value={`$${result.initialCapital.toFixed(2)}`} />
            <Stat
              label="Final Capital"
              value={`$${result.finalCapital.toFixed(2)}`}
              tone={result.finalCapital >= result.initialCapital ? "ok" : "bad"}
            />
          </div>

          {/* Equity curve */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="dm-text-lg flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-primary" /> Equity Curve
              </CardTitle>
            </CardHeader>
            <CardContent>
              {result.equityCurve.length < 2 ? (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">Not enough trades to draw curve.</p>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={result.equityCurve}>
                      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                      <XAxis
                        dataKey="time"
                        tick={{ fontSize: 11, fill: "#64748b" }}
                        tickFormatter={(v: string) => new Date(v).toLocaleDateString("id-ID", { day: "2-digit", month: "short" })}
                      />
                      <YAxis tick={{ fontSize: 11, fill: "#64748b" }} domain={["auto", "auto"]} />
                      <Tooltip
                        contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid #e2e8f0" }}
                        labelFormatter={(v: string) => new Date(v).toLocaleString("id-ID")}
                        formatter={(v: number) => [`$${v.toFixed(2)}`, "Equity"]}
                      />
                      <Line type="monotone" dataKey="equity" stroke="#2563eb" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Trades table */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="dm-text-lg">Backtest Trades ({result.trades.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {result.trades.length === 0 ? (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">No trades generated by the strategy.</p>
              ) : (
                <div className="max-h-96 overflow-y-auto scroll-finx">
                  <table className="w-full dm-text-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground border-b border-border">
                        <th className="py-2 pr-3">Time</th>
                        <th className="py-2 pr-3">Side</th>
                        <th className="py-2 pr-3 text-right">Lots</th>
                        <th className="py-2 pr-3 text-right">Entry</th>
                        <th className="py-2 pr-3 text-right">Exit</th>
                        <th className="py-2 pr-3 text-right">P&L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.trades.map((tr, i) => (
                        <tr key={i} className="border-b border-border/60">
                          <td className="py-1.5 pr-3 text-muted-foreground">{new Date(tr.time).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</td>
                          <td className="py-1.5 pr-3">
                            <Badge variant="outline" className={cn(tr.side === "BUY" ? "text-success border-success/40" : "text-destructive border-destructive/40")}>{tr.side}</Badge>
                          </td>
                          <td className="py-1.5 pr-3 text-right font-mono">{tr.lots}</td>
                          <td className="py-1.5 pr-3 text-right font-mono">{tr.entry}</td>
                          <td className="py-1.5 pr-3 text-right font-mono">{tr.exit}</td>
                          <td className={cn("py-1.5 pr-3 text-right font-mono font-medium", tr.profit >= 0 ? "text-success" : "text-destructive")}>
                            {tr.profit >= 0 ? "+" : ""}{tr.profit.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "ok" | "bad" | "warn" | "neutral";
}) {
  const color = tone === "ok" ? "text-success" : tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <Card>
      <CardContent className="dm-card flex flex-col gap-1">
        <div className="dm-text-sm text-muted-foreground">{label}</div>
        <div className={cn("font-mono dm-text-xl font-semibold", color)}>{value}</div>
      </CardContent>
    </Card>
  );
}
