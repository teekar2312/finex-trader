"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TrendingUp, Award, Percent, Activity, ArrowUp, ArrowDown, Download, Dices, Target, ShieldCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TradeReplay } from "@/components/trading/TradeReplay";
import type { AttributionRow, DisciplineReport, MonteCarloResult, Settings } from "@/types";

interface TradeRow {
  id: number;
  ticket: number;
  symbol: string;
  type: string;
  lots: number;
  openPrice: number;
  closePrice: number | null;
  sl: number;
  tp: number;
  openTime: string;
  closeTime: string | null;
  profit: number | null;
  status: string;
  strategy: string | null;
  aiProvider: string | null;
  aiModel: string | null;
}

interface Stats {
  total: number;
  wins: number;
  losses: number;
  winRate: number;
  profitFactor: number;
  maxDrawdown: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  bestTrade: number;
  worstTrade: number;
  sharpe: number;
  equityCurve: { time: string; equity: number }[];
}

export function PerformanceView() {
  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const pairs = settingsQ.data?.pairs ?? [];
  const strategies = settingsQ.data?.strategies ?? [];

  const [symbol, setSymbol] = useState<string>("ALL");
  const [strategy, setStrategy] = useState<string>("ALL");
  const [provider, setProvider] = useState<string>("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const tradesQ = useQuery<{ trades: TradeRow[] }>({
    queryKey: ["trades-closed-perf"],
    queryFn: async () => (await fetch("/api/trades?status=CLOSED&limit=500")).json(),
    refetchInterval: 30000,
  });

  const allTrades = tradesQ.data?.trades ?? [];

  const filtered = useMemo(() => {
    return allTrades.filter((t) => {
      if (symbol !== "ALL" && t.symbol !== symbol) return false;
      if (strategy !== "ALL" && t.strategy !== strategy) return false;
      if (provider !== "ALL" && t.aiProvider !== provider) return false;
      if (from && t.closeTime && new Date(t.closeTime) < new Date(from)) return false;
      if (to && t.closeTime && new Date(t.closeTime) > new Date(to)) return false;
      return true;
    });
  }, [allTrades, symbol, strategy, provider, from, to]);

  const stats = useMemo<Stats>(() => computeStats(filtered), [filtered]);

  // CSV export (period-aware).
  const exportCsv = () => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    params.set("status", "CLOSED");
    window.open(`/api/trades/export?${params.toString()}`, "_blank");
    toast.success("CSV export dimulai — cek folder unduhan Anda");
  };

  // Attribution analytics.
  const attributionQ = useQuery<{ rows: AttributionRow[]; analyzed: number }>({
    queryKey: ["attribution"],
    queryFn: async () => (await fetch("/api/stats/attribution?limit=500")).json(),
  });

  // Monte Carlo risk-of-ruin.
  const mcMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/stats/monte-carlo?trades=100&sims=5000&ruin=-20");
      return (await res.json()) as { result?: MonteCarloResult; error?: string };
    },
    onSuccess: (data) => {
      if (data.error) toast.error(data.error);
    },
  });

  // Discipline score.
  const disciplineQ = useQuery<{ report: DisciplineReport }>({
    queryKey: ["discipline"],
    queryFn: async () => (await fetch("/api/stats/discipline?limit=100")).json(),
  });

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" /> Performance Filters
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="space-y-1">
              <Label className="dm-text-sm">Symbol</Label>
              <Select value={symbol} onValueChange={setSymbol}>
                <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All symbols</SelectItem>
                  {pairs.map((p) => (
                    <SelectItem key={p.symbol} value={p.symbol}>{p.display}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Strategy</Label>
              <Select value={strategy} onValueChange={setStrategy}>
                <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All strategies</SelectItem>
                  {strategies.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">AI Provider</Label>
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All</SelectItem>
                  <SelectItem value="groq">Groq</SelectItem>
                  <SelectItem value="ollama">Ollama</SelectItem>
                  <SelectItem value="ensemble">Ensemble</SelectItem>
                  <SelectItem value="manual">Manual</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">From</Label>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">To</Label>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 dm-text-sm" />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <Button variant="outline" size="sm" onClick={exportCsv} className="gap-2">
              <Download className="h-4 w-4" /> Export CSV (periode ini)
            </Button>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="attribution">Attribution</TabsTrigger>
          <TabsTrigger value="risk">Risk Simulation</TabsTrigger>
          <TabsTrigger value="discipline">Discipline</TabsTrigger>
          <TabsTrigger value="replay">Replay</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard icon={<Activity className="h-4 w-4" />} label="Total Trades" value={String(stats.total)} />
        <StatCard icon={<Percent className="h-4 w-4" />} label="Win Rate" value={`${(stats.winRate * 100).toFixed(1)}%`} tone={stats.winRate >= 0.5 ? "ok" : "bad"} />
        <StatCard icon={<Award className="h-4 w-4" />} label="Profit Factor" value={stats.profitFactor.toFixed(2)} tone={stats.profitFactor >= 1.5 ? "ok" : stats.profitFactor < 1 ? "bad" : "warn"} />
        <StatCard icon={<ArrowDown className="h-4 w-4" />} label="Max Drawdown" value={`${stats.maxDrawdown.toFixed(2)}%`} tone="bad" />
        <StatCard icon={<ArrowUp className="h-4 w-4" />} label="Expectancy" value={`$${stats.expectancy.toFixed(2)}`} tone={stats.expectancy >= 0 ? "ok" : "bad"} />
        <StatCard icon={<ArrowUp className="h-4 w-4" />} label="Avg Win" value={`$${stats.avgWin.toFixed(2)}`} tone="ok" />
        <StatCard icon={<ArrowDown className="h-4 w-4" />} label="Avg Loss" value={`$${stats.avgLoss.toFixed(2)}`} tone="bad" />
        <StatCard icon={<ArrowUp className="h-4 w-4" />} label="Best Trade" value={`$${stats.bestTrade.toFixed(2)}`} tone="ok" />
        <StatCard icon={<ArrowDown className="h-4 w-4" />} label="Worst Trade" value={`$${stats.worstTrade.toFixed(2)}`} tone="bad" />
        <StatCard icon={<Activity className="h-4 w-4" />} label="Sharpe Ratio" value={Number.isFinite(stats.sharpe) ? stats.sharpe.toFixed(2) : "—"} tone={stats.sharpe >= 1 ? "ok" : stats.sharpe < 0 ? "bad" : "warn"} />
      </div>

      {/* Equity curve */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="dm-text-lg">Equity Curve</CardTitle>
        </CardHeader>
        <CardContent>
          {stats.equityCurve.length < 2 ? (
            <p className="dm-text-sm text-muted-foreground py-6 text-center">
              Not enough closed trades to draw an equity curve. {stats.total} trade(s) in current filter.
            </p>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={stats.equityCurve}>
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
          <CardTitle className="dm-text-lg">Closed Trades ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <p className="dm-text-sm text-muted-foreground py-6 text-center">No trades match the current filter.</p>
          ) : (
            <div className="max-h-96 overflow-y-auto scroll-finx">
              <table className="w-full dm-text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b border-border">
                    <th className="py-2 pr-3">Closed</th>
                    <th className="py-2 pr-3">Symbol</th>
                    <th className="py-2 pr-3">Side</th>
                    <th className="py-2 pr-3 text-right">Lots</th>
                    <th className="py-2 pr-3 text-right">P&L</th>
                    <th className="py-2 pr-3">Strategy</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((t) => (
                    <tr key={t.id} className="border-b border-border/60">
                      <td className="py-1.5 pr-3 text-muted-foreground">{t.closeTime ? new Date(t.closeTime).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) : "—"}</td>
                      <td className="py-1.5 pr-3 font-medium">{t.symbol}</td>
                      <td className="py-1.5 pr-3">
                        <Badge variant="outline" className={cn(t.type === "BUY" ? "text-success border-success/40" : "text-destructive border-destructive/40")}>{t.type}</Badge>
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono">{t.lots}</td>
                      <td className={cn("py-1.5 pr-3 text-right font-mono font-medium", (t.profit ?? 0) >= 0 ? "text-success" : "text-destructive")}>
                        {(t.profit ?? 0) >= 0 ? "+" : ""}{(t.profit ?? 0).toFixed(2)}
                      </td>
                      <td className="py-1.5 pr-3 text-muted-foreground">{t.strategy ?? "manual"}{t.aiProvider ? ` (${t.aiProvider})` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>

        {/* ---- Attribution tab ---- */}
        <TabsContent value="attribution" className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="dm-text-lg flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" /> Attribution Matrix
              </CardTitle>
              <p className="dm-text-sm text-muted-foreground">
                Win rate & P&L per kombinasi strategi x sesi (saat entry) x pair, dari {attributionQ.data?.analyzed ?? 0} trade tertutup. Dipakai untuk memutuskan strategi mana yang layak dipertahankan.
              </p>
            </CardHeader>
            <CardContent>
              {(attributionQ.data?.rows ?? []).length === 0 ? (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">
                  Belum ada trade tertutup untuk dianalisis. Data muncul otomatis setelah posisi ditutup.
                </p>
              ) : (
                <div className="max-h-[500px] overflow-y-auto scroll-finx">
                  <table className="w-full dm-text-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground border-b border-border">
                        <th className="py-2 pr-3">Strategy</th>
                        <th className="py-2 pr-3">Session</th>
                        <th className="py-2 pr-3">Symbol</th>
                        <th className="py-2 pr-3 text-right">Trades</th>
                        <th className="py-2 pr-3 text-right">Win Rate</th>
                        <th className="py-2 pr-3 text-right">P&L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(attributionQ.data?.rows ?? []).map((r) => (
                        <tr key={r.key} className="border-b border-border/60">
                          <td className="py-1.5 pr-3 font-medium">{r.strategy}</td>
                          <td className="py-1.5 pr-3">
                            <Badge variant="outline" className={r.session === "overlap" ? "text-primary border-primary/40" : "text-muted-foreground border-border"}>
                              {r.session}
                            </Badge>
                          </td>
                          <td className="py-1.5 pr-3 font-mono">{r.symbol}</td>
                          <td className="py-1.5 pr-3 text-right font-mono">{r.trades}</td>
                          <td className={cn("py-1.5 pr-3 text-right font-mono", r.winRate >= 0.5 ? "text-success" : r.winRate < 0.35 ? "text-destructive" : "text-warning")}>
                            {(r.winRate * 100).toFixed(0)}%
                          </td>
                          <td className={cn("py-1.5 pr-3 text-right font-mono font-medium", r.pnl >= 0 ? "text-success" : "text-destructive")}>
                            {r.pnl >= 0 ? "+" : ""}{r.pnl.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---- Monte Carlo tab ---- */}
        <TabsContent value="risk" className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="dm-text-lg flex items-center gap-2">
                    <Dices className="h-4 w-4 text-primary" /> Monte Carlo Risk-of-Ruin
                  </CardTitle>
                  <p className="dm-text-sm text-muted-foreground">
                    Simulasi 5.000 jalur alternatif dari win rate & rata-rata win/loss riil Anda. Ambang ruin = -20% ekuitas.
                  </p>
                </div>
                <Button onClick={() => mcMutation.mutate()} disabled={mcMutation.isPending} className="gap-2">
                  {mcMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />}
                  Jalankan Simulasi
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {mcMutation.data?.result ? (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
                    <StatCard icon={<ShieldCheck className="h-4 w-4" />} label="Risk of Ruin" value={`${mcMutation.data.result.riskOfRuinPct.toFixed(1)}%`} tone={mcMutation.data.result.riskOfRuinPct < 5 ? "ok" : mcMutation.data.result.riskOfRuinPct < 20 ? "warn" : "bad"} />
                    <StatCard icon={<Percent className="h-4 w-4" />} label="Prob. Profit" value={`${mcMutation.data.result.probProfitPct.toFixed(1)}%`} tone={mcMutation.data.result.probProfitPct >= 50 ? "ok" : "bad"} />
                    <StatCard icon={<ArrowUp className="h-4 w-4" />} label="Median Return" value={`${mcMutation.data.result.medianReturnPct.toFixed(1)}%`} tone={mcMutation.data.result.medianReturnPct >= 0 ? "ok" : "bad"} />
                    <StatCard icon={<ArrowUp className="h-4 w-4" />} label="P95 (optimis)" value={`${mcMutation.data.result.p95ReturnPct.toFixed(1)}%`} tone="ok" />
                    <StatCard icon={<ArrowDown className="h-4 w-4" />} label="P5 (pesimis)" value={`${mcMutation.data.result.p5ReturnPct.toFixed(1)}%`} tone="bad" />
                  </div>
                  <p className="dm-text-sm text-muted-foreground">
                    Berdasarkan {mcMutation.data.result.simulations.toLocaleString("id-ID")} simulasi x {mcMutation.data.result.tradesPerSim} trade,
                    win rate {(mcMutation.data.result.winRate * 100).toFixed(1)}%, avg win {mcMutation.data.result.avgWinPct.toFixed(2)}% / avg loss {mcMutation.data.result.avgLossPct.toFixed(2)}% ekuitas.
                    Risk of ruin &gt; 20% berarti ukuran posisi terlalu besar untuk edge tersebut.
                  </p>
                </>
              ) : mcMutation.data?.error ? (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">{mcMutation.data.error}</p>
              ) : (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">
                  Klik "Jalankan Simulasi" — butuh minimal 5 trade tertutup untuk memodelkan dari data riil Anda.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---- Discipline tab ---- */}
        <TabsContent value="replay" className="space-y-4">
          <TradeReplay />
        </TabsContent>

        <TabsContent value="discipline" className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="dm-text-lg flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary" /> Discipline Score
              </CardTitle>
              <p className="dm-text-sm text-muted-foreground">
                Seberapa patuh eksekusi Anda terhadap aturan sistem sendiri (sesi, SL broker, jarak SL, hold time, hindari Fase 1 berita).
              </p>
            </CardHeader>
            <CardContent>
              {disciplineQ.data?.report ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className={cn(
                      "font-mono dm-text-4xl font-bold",
                      disciplineQ.data.report.score >= 80 ? "text-success" : disciplineQ.data.report.score >= 60 ? "text-warning" : "text-destructive"
                    )}>
                      {disciplineQ.data.report.score}
                      <span className="dm-text-lg text-muted-foreground">/100</span>
                    </div>
                    <div className="dm-text-sm text-muted-foreground">
                      Dari {disciplineQ.data.report.tradesChecked} trade tertutup terakhir
                    </div>
                  </div>
                  <div className="space-y-2">
                    {disciplineQ.data.report.breakdown.map((b) => {
                      const pct = b.total > 0 ? (b.pass / b.total) * 100 : 0;
                      return (
                        <div key={b.label} className="flex items-center gap-3">
                          <div className="w-64 dm-text-sm text-right shrink-0">{b.label}</div>
                          <div className="flex-1 h-2.5 bg-muted rounded-full overflow-hidden">
                            <div
                              className={cn("h-full rounded-full", pct >= 80 ? "bg-success" : pct >= 50 ? "bg-warning" : "bg-destructive")}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="w-20 dm-text-sm font-mono text-muted-foreground shrink-0">{b.pass}/{b.total}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">Memuat skor disiplin...</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({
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
    <Card>
      <CardContent className="dm-card flex flex-col gap-1">
        <div className="flex items-center gap-2 dm-text-sm text-muted-foreground">{icon}<span>{label}</span></div>
        <div className={cn("font-mono dm-text-xl font-semibold", color)}>{value}</div>
      </CardContent>
    </Card>
  );
}

function computeStats(trades: TradeRow[]): Stats {
  const closed = trades.filter((t) => t.closeTime && t.profit != null);
  const total = closed.length;
  if (total === 0) {
    return {
      total: 0, wins: 0, losses: 0, winRate: 0, profitFactor: 0,
      maxDrawdown: 0, avgWin: 0, avgLoss: 0, expectancy: 0,
      bestTrade: 0, worstTrade: 0, sharpe: 0, equityCurve: [],
    };
  }
  const profits = closed.map((t) => t.profit ?? 0);
  const wins = profits.filter((p) => p > 0);
  const losses = profits.filter((p) => p < 0);
  const grossWin = wins.reduce((s, p) => s + p, 0);
  const grossLoss = Math.abs(losses.reduce((s, p) => s + p, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const winRate = wins.length / total;
  const expectancy = (winRate * avgWin) - ((1 - winRate) * avgLoss);

  // Equity curve (sorted ascending by closeTime)
  const sorted = [...closed].sort((a, b) => new Date(a.closeTime!).getTime() - new Date(b.closeTime!).getTime());
  let running = 0;
  let peak = 0;
  let maxDd = 0;
  const equityCurve = sorted.map((t) => {
    running += t.profit ?? 0;
    if (running > peak) peak = running;
    const dd = peak - running;
    if (dd > maxDd) maxDd = dd;
    return { time: t.closeTime!, equity: running };
  });

  // Max drawdown as % of peak (rough)
  const startEq = 1000; // assume $1000 baseline for pct
  const maxDrawdownPct = peak > 0 ? (maxDd / Math.max(startEq, peak)) * 100 : 0;

  // Sharpe (per-trade, annualization skipped — rough proxy)
  const mean = profits.reduce((s, p) => s + p, 0) / total;
  const variance = profits.reduce((s, p) => s + (p - mean) ** 2, 0) / total;
  const std = Math.sqrt(variance);
  const sharpe = std > 0 ? mean / std : 0;

  return {
    total,
    wins: wins.length,
    losses: losses.length,
    winRate,
    profitFactor: Number.isFinite(profitFactor) ? profitFactor : 0,
    maxDrawdown: maxDrawdownPct,
    avgWin,
    avgLoss,
    expectancy,
    bestTrade: Math.max(...profits),
    worstTrade: Math.min(...profits),
    sharpe,
    equityCurve,
  };
}
