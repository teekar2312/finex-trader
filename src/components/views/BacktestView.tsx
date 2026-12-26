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
import { Play, Loader2, FlaskConical, TrendingUp, RefreshCw, Repeat } from "lucide-react";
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
import type { BacktestResult, Settings, WalkForwardResult } from "@/types";

interface CandleCoverageRow {
  symbol: string;
  timeframe: string;
  count: number;
  earliest: string | null;
  latest: string | null;
}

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

  // Walk-forward state.
  const [wfSymbol, setWfSymbol] = useState("XAUUSD");
  const [wfFolds, setWfFolds] = useState(4);
  const [wfRunning, setWfRunning] = useState(false);
  const [wfResult, setWfResult] = useState<(WalkForwardResult & { source?: string }) | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Candle store coverage for the configured pairs.
  const coverageQ = useQuery<{ coverage: CandleCoverageRow[] }>({
    queryKey: ["candle-coverage"],
    queryFn: async () => (await fetch("/api/mt5/sync-candles?tf=M15")).json(),
    refetchInterval: 60_000,
  });

  const syncCandles = async () => {
    setSyncing(true);
    const t = toast.loading("Syncing M15 candles from MT5 bridge...");
    try {
      const res = await fetch("/api/mt5/sync-candles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbols: pairs.map((p) => p.symbol), timeframe: "M15", count: 3000 }),
      });
      const data = (await res.json()) as { results?: { symbol: string; saved: number; error?: string }[]; error?: string };
      if (data.error) {
        toast.error(data.error, { id: t, duration: 6000 });
      } else {
        const saved = (data.results ?? []).reduce((s, r) => s + r.saved, 0);
        const detail = (data.results ?? []).map((r) => `${r.symbol}: ${r.saved}`).join(", ");
        toast.success(`Synced ${saved} M15 candles (${detail})`, { id: t, duration: 6000 });
        coverageQ.refetch();
      }
    } catch {
      toast.error("Sync request failed", { id: t });
    } finally {
      setSyncing(false);
    }
  };

  const runWf = async () => {
    setWfRunning(true);
    setWfResult(null);
    const t = toast.loading(`Running walk-forward (${wfFolds} folds) on ${wfSymbol}...`);
    try {
      const res = await fetch("/api/backtest/walkforward", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: wfSymbol, folds: wfFolds }),
      });
      const data = (await res.json()) as WalkForwardResult & { error?: string };
      if (data.error) {
        toast.error(data.error, { id: t, duration: 8000 });
      } else {
        toast.success(`Walk-forward done: OOS win ${(data.oosWinRate * 100).toFixed(1)}%, PF ${data.oosProfitFactor}`, { id: t });
        setWfResult(data);
      }
    } catch {
      toast.error("Walk-forward request failed", { id: t });
    } finally {
      setWfRunning(false);
    }
  };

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

      {/* ---- Candle data + Walk-forward optimization ---- */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Candle store */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="dm-text-lg flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-primary" /> Candle Store (M15)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="dm-text-sm text-muted-foreground leading-snug">
              Persisted M15 history in SQLite for backtest, walk-forward, and ATR stops. Sync from the bridge before running analyses.
            </p>
            <Button variant="outline" size="sm" onClick={syncCandles} disabled={syncing || pairs.length === 0} className="gap-2">
              {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {syncing ? "Syncing..." : "Sync Candles"}
            </Button>
            <div className="space-y-1.5">
              {(coverageQ.data?.coverage ?? []).map((c) => (
                <div key={c.symbol} className="flex items-center justify-between dm-text-sm border-b border-border/60 pb-1">
                  <span className="font-mono">{c.symbol}</span>
                  <span className={cn("font-mono", c.count >= 200 ? "text-success" : "text-warning")}>
                    {c.count} bars{c.latest ? ` · s/d ${new Date(c.latest).toLocaleDateString("id-ID", { day: "2-digit", month: "short" })}` : ""}
                  </span>
                </div>
              ))}
              {(coverageQ.data?.coverage ?? []).length === 0 && (
                <p className="dm-text-sm text-muted-foreground">No candles stored yet — run a sync.</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Walk-forward */}
        <Card className="xl:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="dm-text-lg flex items-center gap-2">
              <Repeat className="h-4 w-4 text-primary" /> Walk-Forward Optimization
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="dm-text-sm text-muted-foreground leading-snug">
              Split history into folds, pick the best strategy on each TRAIN window, evaluate it out-of-sample on the next TEST window. Needs ≥200 M15 candles.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1 w-36">
                <Label className="dm-text-sm">Symbol</Label>
                <Select value={wfSymbol} onValueChange={setWfSymbol}>
                  <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {pairs.map((p) => (
                      <SelectItem key={p.symbol} value={p.symbol}>{p.display}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 w-28">
                <Label className="dm-text-sm">Folds</Label>
                <Select value={String(wfFolds)} onValueChange={(v) => setWfFolds(Number(v))}>
                  <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[2, 3, 4, 6, 8].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button size="sm" onClick={runWf} disabled={wfRunning} className="gap-2">
                {wfRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                {wfRunning ? "Running..." : "Run Walk-Forward"}
              </Button>
            </div>

            {wfResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <Stat label="OOS Trades" value={String(wfResult.oosTotalTrades)} />
                  <Stat label="OOS Win Rate" value={`${(wfResult.oosWinRate * 100).toFixed(1)}%`} tone={wfResult.oosWinRate >= 0.5 ? "ok" : "bad"} />
                  <Stat label="OOS Profit (R)" value={`${wfResult.oosProfit >= 0 ? "+" : ""}${wfResult.oosProfit.toFixed(2)}`} tone={wfResult.oosProfit >= 0 ? "ok" : "bad"} />
                  <Stat label="OOS Profit Factor" value={wfResult.oosProfitFactor.toFixed(2)} tone={wfResult.oosProfitFactor >= 1.3 ? "ok" : "warn"} />
                  <Stat label="Candles Used" value={String(wfResult.candlesUsed)} />
                </div>

                <div className="overflow-x-auto scroll-finx">
                  <table className="w-full dm-text-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground border-b border-border">
                        <th className="py-2 pr-3">Fold</th>
                        <th className="py-2 pr-3">Best Strategy (train)</th>
                        <th className="py-2 pr-3 text-right">Train R</th>
                        <th className="py-2 pr-3 text-right">Test R (OOS)</th>
                        <th className="py-2 pr-3 text-right">Test Trades</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wfResult.folds.map((f) => (
                        <tr key={f.fold} className="border-b border-border/60">
                          <td className="py-1.5 pr-3 font-mono">{f.fold}</td>
                          <td className="py-1.5 pr-3">
                            <Badge variant="outline" className="text-primary border-primary/40">{f.bestStrategy}</Badge>
                          </td>
                          <td className={cn("py-1.5 pr-3 text-right font-mono", f.trainProfit >= 0 ? "text-success" : "text-destructive")}>
                            {f.trainProfit >= 0 ? "+" : ""}{f.trainProfit.toFixed(2)}
                          </td>
                          <td className={cn("py-1.5 pr-3 text-right font-mono font-medium", f.testProfit >= 0 ? "text-success" : "text-destructive")}>
                            {f.testProfit >= 0 ? "+" : ""}{f.testProfit.toFixed(2)}
                          </td>
                          <td className="py-1.5 pr-3 text-right font-mono text-muted-foreground">{f.testTrades}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap gap-2">
                  {wfResult.perStrategy.map((ps) => (
                    <Badge key={ps.strategy} variant="outline" className={cn("gap-1.5", ps.testProfit >= 0 ? "border-success/40 text-success" : "border-destructive/40 text-destructive")}>
                      {ps.strategy}: picked {ps.picked}× · OOS {ps.testProfit >= 0 ? "+" : ""}{ps.testProfit.toFixed(2)}R
                    </Badge>
                  ))}
                </div>
                <p className="dm-text-xs text-muted-foreground">
                  Source: {wfResult.source === "db" ? "SQLite candle store" : "live bridge fetch"}. Positive OOS R with profit factor &gt; 1.3 across folds suggests the rotation has a real edge; negative OOS despite good train results = overfitting warning.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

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
