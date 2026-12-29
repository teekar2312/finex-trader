"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  ReferenceDot,
} from "recharts";
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Film } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface ClosedTrade {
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
  closeTime: string;
  profit: number | null;
  strategy: string | null;
  exitReason?: string | null;
}

interface ReplayData {
  ok: boolean;
  trade: ClosedTrade;
  candles: { time: number; open: number; high: number; low: number; close: number }[];
  source: string;
}

/**
 * Trade replay (Tier-3 feature): re-watch a closed trade candle-by-candle
 * with entry/exit markers and SL/TP lines. Data comes from the local candle
 * store (M15 history synced by the scheduler) via /api/trades/replay.
 */
export function TradeReplay() {
  const qc = useQueryClient();
  const [tradeId, setTradeId] = useState<string>("");
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const closedQ = useQuery<{ trades: ClosedTrade[] }>({
    queryKey: ["trades-replay-list"],
    queryFn: async () => (await fetch("/api/trades?status=CLOSED&limit=50")).json() as Promise<{ trades: ClosedTrade[] }>,
    refetchInterval: 60_000,
  });
  const trades = closedQ.data?.trades ?? [];

  const replayQ = useQuery<ReplayData>({
    queryKey: ["trades-replay", tradeId],
    queryFn: async () => {
      const res = await fetch(`/api/trades/replay?id=${tradeId}`);
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "replay unavailable");
      }
      return (await res.json()) as ReplayData;
    },
    enabled: !!tradeId,
    retry: false,
  });

  const candles = replayQ.data?.candles ?? [];
  const trade = replayQ.data?.trade;

  // Reset the cursor when a new trade is picked.
  useEffect(() => {
    setIdx(0);
    setPlaying(false);
  }, [tradeId]);

  // Play loop: advance one candle every 400ms.
  useEffect(() => {
    if (playRef.current) clearInterval(playRef.current);
    if (playing && candles.length > 0) {
      playRef.current = setInterval(() => {
        setIdx((i) => {
          if (i >= candles.length - 1) {
            setPlaying(false);
            return i;
          }
          return i + 1;
        });
      }, 400);
    }
    return () => {
      if (playRef.current) clearInterval(playRef.current);
    };
  }, [playing, candles.length]);

  const visible = useMemo(() => candles.slice(0, Math.max(1, idx + 1)), [candles, idx]);
  const last = visible[visible.length - 1];

  // Marker positions only appear once the playhead passes entry/exit time.
  const openMs = trade ? new Date(trade.openTime).getTime() : 0;
  const closeMs = trade ? new Date(trade.closeTime).getTime() : 0;
  const showEntry = trade && last && last.time * 1000 >= openMs;
  const showExit = trade && last && last.time * 1000 >= closeMs;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Film className="h-4 w-4" /> Trade Replay
          </CardTitle>
          <div className="flex items-center gap-2">
            <Select value={tradeId} onValueChange={setTradeId}>
              <SelectTrigger className="h-8 w-64 dm-text-sm">
                <SelectValue placeholder="Pilih trade tertutup..." />
              </SelectTrigger>
              <SelectContent>
                {trades.length === 0 && (
                  <div className="px-3 py-2 dm-text-sm text-muted-foreground">Belum ada trade tertutup</div>
                )}
                {trades.slice(0, 50).map((t) => (
                  <SelectItem key={t.id} value={String(t.id)} className="dm-text-sm">
                    #{t.ticket} {t.symbol} {t.type} {(t.profit ?? 0) >= 0 ? "+" : ""}
                    {(t.profit ?? 0).toFixed(2)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {tradeId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIdx(0);
                  setPlaying(false);
                  qc.invalidateQueries({ queryKey: ["trades-replay", tradeId] });
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {!tradeId && (
          <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
            <Film className="mb-2 h-8 w-8 opacity-40" />
            <span className="dm-text-sm">
              Pilih trade tertutup untuk menonton ulang eksekusinya candle-per-candle
            </span>
          </div>
        )}
        {tradeId && replayQ.isLoading && (
          <div className="py-10 text-center dm-text-sm text-muted-foreground">Memuat candle...</div>
        )}
        {tradeId && replayQ.isError && (
          <div className="py-10 text-center dm-text-sm text-destructive">
            {(replayQ.error as Error).message}
          </div>
        )}
        {tradeId && replayQ.data && candles.length === 0 && (
          <div className="py-10 text-center dm-text-sm text-muted-foreground">
            Candle historis untuk trade ini belum tersinkron. Tunggu candle-sync berjalan (M15) atau pakai trade yang lebih baru.
          </div>
        )}
        {trade && candles.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 dm-text-sm">
              <Badge variant={trade.type === "BUY" ? "default" : "secondary"}>{trade.type}</Badge>
              <span className="font-medium">{trade.symbol}</span>
              <span className="text-muted-foreground">{trade.lots} lot</span>
              <span className={cn("font-mono", (trade.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-600")}>
                {(trade.profit ?? 0) >= 0 ? "+" : ""}
                {(trade.profit ?? 0).toFixed(2)}
              </span>
              {trade.exitReason && (
                <Badge variant="outline" className="dm-text-xs">exit: {trade.exitReason}</Badge>
              )}
              {replayQ.data?.source === "db" && (
                <Badge variant="outline" className="dm-text-xs">candle: local M15</Badge>
              )}
            </div>

            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={visible}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis
                    dataKey="time"
                    tickFormatter={(t: number) => new Date(t * 1000).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                    tick={{ fontSize: 11 }}
                    minTickGap={40}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={{ fontSize: 11 }}
                    width={70}
                    tickFormatter={(v: number) => v.toFixed(trade.symbol.includes("XAU") ? 2 : 4)}
                  />
                  <Tooltip
                    labelFormatter={(t) => new Date(Number(t) * 1000).toLocaleString("id-ID")}
                    formatter={(v: number, name) => [v, String(name)]}
                  />
                  <Bar dataKey="high" fill="transparent" />
                  <Bar dataKey="low" fill="transparent" />
                  <Line dataKey="close" dot={false} strokeWidth={2} isAnimationActive={false} />
                  {showEntry && (
                    <ReferenceDot
                      x={candles.find((c) => c.time * 1000 >= openMs)?.time ?? visible[0].time}
                      y={trade.openPrice}
                      r={6}
                      fill={trade.type === "BUY" ? "#10b981" : "#ef4444"}
                      stroke="#fff"
                      ifOverflow="extendDomain"
                    />
                  )}
                  {showExit && (
                    <ReferenceDot
                      x={candles.find((c) => c.time * 1000 >= closeMs)?.time ?? last.time}
                      y={trade.closePrice ?? trade.openPrice}
                      r={6}
                      fill={(trade.profit ?? 0) >= 0 ? "#10b981" : "#ef4444"}
                      stroke="#fff"
                      ifOverflow="extendDomain"
                    />
                  )}
                  <ReferenceLine y={trade.sl} stroke="#ef4444" strokeDasharray="4 2" ifOverflow="extendDomain" />
                  <ReferenceLine y={trade.tp} stroke="#10b981" strokeDasharray="4 2" ifOverflow="extendDomain" />
                  <ReferenceLine y={trade.openPrice} stroke="#94a3b8" strokeDasharray="2 4" ifOverflow="extendDomain" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setIdx(0)} disabled={idx === 0}>
                <SkipBack className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant={playing ? "secondary" : "default"}
                size="sm"
                onClick={() => setPlaying((p) => !p)}
                disabled={idx >= candles.length - 1}
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIdx((i) => Math.min(i + 1, candles.length - 1))}
                disabled={idx >= candles.length - 1}
              >
                <SkipForward className="h-3.5 w-3.5" />
              </Button>
              <input
                type="range"
                min={0}
                max={Math.max(0, candles.length - 1)}
                value={idx}
                onChange={(e) => {
                  setPlaying(false);
                  setIdx(Number(e.target.value));
                }}
                className="flex-1"
              />
              <span className="dm-text-xs text-muted-foreground whitespace-nowrap">
                {idx + 1}/{candles.length} · {last ? last.close.toFixed(trade.symbol.includes("XAU") ? 2 : 4) : "-"}
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
