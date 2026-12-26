"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import type { Candle } from "@/types";

const TIMEFRAMES = ["M1", "M5", "M15", "H1"];

interface TradeMark {
  ticket: number;
  symbol: string;
  type: string;
  openPrice: number;
  closePrice: number | null;
  openTime: string;
  closeTime: string | null;
  profit: number | null;
  status: string;
}

export function ChartPanel({ height = 360 }: { height?: number }) {
  const symbol = useAppStore((s) => s.symbol);
  const [tf, setTf] = useState("M15");
  const [count] = useState(120);
  const [showMarkers, setShowMarkers] = useState(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);

  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setWidth(e.contentRect.width);
    });
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const q = useQuery<{ candles: Candle[]; mocked?: boolean }>({
    queryKey: ["candles", symbol, tf, count],
    queryFn: async () => {
      const res = await fetch(`/api/mt5/candles?symbol=${symbol}&tf=${tf}&count=${count}`);
      return (await res.json()) as { candles: Candle[]; mocked?: boolean };
    },
    refetchInterval: 10000,
  });

  // Recent trades (open + closed) for the marker overlay.
  const tradesQ = useQuery<{ trades: TradeMark[] }>({
    queryKey: ["chart-trades", symbol],
    queryFn: async () => (await fetch(`/api/trades?limit=100`)).json(),
    refetchInterval: 30000,
  });

  const candles = q.data?.candles ?? [];
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const change = last && prev ? last.close - prev.close : 0;
  const up = change >= 0;

  const { paths, minP, maxP } = useMemo(() => computeLayout(candles, width, height), [candles, width, height]);

  // Map trades to chart coordinates: entry (triangle) + exit (x) markers.
  const markers = useMemo(() => {
    if (!showMarkers || candles.length === 0) return [];
    const slot = width / candles.length;
    const padTop = 14;
    const padBottom = 10;
    const usableH = height - padTop - padBottom;
    const range = maxP - minP || 1;
    const firstT = candles[0].time;
    const stepSec = candles.length > 1 ? candles[1].time - candles[0].time : 900;
    const yOf = (p: number) => padTop + (1 - (p - minP) / range) * usableH;

    const relevant = (tradesQ.data?.trades ?? []).filter((t) => t.symbol === symbol);
    const out: {
      x: number;
      y: number;
      dir: "up" | "down";
      kind: "entry" | "exit";
      label: string;
      profit: number | null;
      color: string;
    }[] = [];
    for (const t of relevant) {
      const openSec = Math.floor(new Date(t.openTime).getTime() / 1000);
      const idx = Math.round((openSec - firstT) / stepSec);
      if (idx < 0 || idx >= candles.length) continue;
      const cx = idx * slot + slot / 2;
      const win = (t.profit ?? 0) > 0;
      out.push({
        x: cx,
        y: yOf(t.openPrice),
        dir: t.type === "BUY" ? "up" : "down",
        kind: "entry",
        label: `#${t.ticket} ${t.type} @ ${t.openPrice}${t.status === "OPEN" ? " (OPEN)" : ""}`,
        profit: t.profit,
        color: t.type === "BUY" ? "#16a34a" : "#dc2626",
      });
      if (t.closePrice && t.closeTime) {
        const closeSec = Math.floor(new Date(t.closeTime).getTime() / 1000);
        const cIdx = Math.round((closeSec - firstT) / stepSec);
        if (cIdx >= 0 && cIdx < candles.length) {
          out.push({
            x: cIdx * slot + slot / 2,
            y: yOf(t.closePrice),
            dir: t.type === "BUY" ? "down" : "up",
            kind: "exit",
            label: `#${t.ticket} close @ ${t.closePrice} (${(t.profit ?? 0) >= 0 ? "+" : ""}${(t.profit ?? 0).toFixed(2)})`,
            profit: t.profit,
            color: win ? "#16a34a" : "#dc2626",
          });
        }
      }
    }
    return out;
  }, [showMarkers, candles, width, height, minP, maxP, tradesQ.data, symbol]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            {symbol}
            {last && (
              <span className={cn("font-mono dm-text-lg", up ? "text-success" : "text-destructive")}>
                {last.close}
                <span className="dm-text-sm ml-1">{up ? "+" : ""}{change.toFixed(last.close > 100 ? 2 : 5)}</span>
              </span>
            )}
          </CardTitle>
          <div className="flex items-center gap-2">
            {q.data?.mocked && (
              <Badge variant="outline" className="text-muted-foreground border-border">mock data</Badge>
            )}
            <button
              type="button"
              onClick={() => setShowMarkers((v) => !v)}
              className={cn(
                "h-8 px-3 rounded-md border dm-text-sm transition-colors",
                showMarkers
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:bg-muted"
              )}
              title="Tampilkan/sembunyikan penanda entry & exit trade"
            >
              Trade markers
            </button>
            <Select value={tf} onValueChange={setTf}>
              <SelectTrigger className="h-8 w-[80px] dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {TIMEFRAMES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div ref={wrapRef} className="w-full overflow-hidden">
          {candles.length === 0 ? (
            <div className="flex items-center justify-center text-muted-foreground dm-text-sm" style={{ height }}>
              Loading candles...
            </div>
          ) : (
            <svg width={width} height={height} className="block" role="img" aria-label={`${symbol} ${tf} candlestick chart with trade markers`}>
              {/* grid lines */}
              {[0.25, 0.5, 0.75].map((g) => (
                <line key={g} x1={0} x2={width} y1={height * g} y2={height * g} stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth={0.5} />
              ))}
              {/* price labels */}
              <text x={4} y={12} className="dm-text-sm" fill="#64748b">{fmt(maxP)}</text>
              <text x={4} y={height / 2} className="dm-text-sm" fill="#64748b">{fmt((maxP + minP) / 2)}</text>
              <text x={4} y={height - 4} className="dm-text-sm" fill="#64748b">{fmt(minP)}</text>
              {/* candles */}
              {paths.map((p, i) => (
                <g key={i} className={p.up ? "finx-candle-up" : "finx-candle-down"}>
                  <line x1={p.cx} x2={p.cx} y1={p.highY} y2={p.lowY} strokeWidth={1} />
                  <rect x={p.x} y={p.y} width={p.w} height={Math.max(1, p.h)} rx={0.5} />
                </g>
              ))}
              {/* trade markers: entry triangles + exit crosses */}
              {markers.map((m, i) =>
                m.kind === "entry" ? (
                  <g key={`e${i}`}>
                    <title>{m.label}</title>
                    <polygon
                      points={
                        m.dir === "up"
                          ? `${m.x},${m.y - 7} ${m.x - 5},${m.y + 4} ${m.x + 5},${m.y + 4}`
                          : `${m.x},${m.y + 7} ${m.x - 5},${m.y - 4} ${m.x + 5},${m.y - 4}`
                      }
                      fill={m.color}
                      fillOpacity={0.9}
                      stroke="#ffffff"
                      strokeWidth={0.6}
                    />
                  </g>
                ) : (
                  <g key={`x${i}`}>
                    <title>{m.label}</title>
                    <line x1={m.x - 4} y1={m.y - 4} x2={m.x + 4} y2={m.y + 4} stroke={m.color} strokeWidth={2} />
                    <line x1={m.x - 4} y1={m.y + 4} x2={m.x + 4} y2={m.y - 4} stroke={m.color} strokeWidth={2} />
                  </g>
                )
              )}
            </svg>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function computeLayout(candles: Candle[], width: number, height: number) {
  if (!candles.length) return { paths: [], minP: 0, maxP: 1 };
  const padTop = 14;
  const padBottom = 10;
  const usableH = height - padTop - padBottom;
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const maxP = Math.max(...highs);
  const minP = Math.min(...lows);
  const range = maxP - minP || 1;
  const slot = width / candles.length;
  const bodyW = Math.max(2, slot * 0.65);
  const paths = candles.map((c, i) => {
    const cx = i * slot + slot / 2;
    const highY = padTop + (1 - (c.high - minP) / range) * usableH;
    const lowY = padTop + (1 - (c.low - minP) / range) * usableH;
    const openY = padTop + (1 - (c.open - minP) / range) * usableH;
    const closeY = padTop + (1 - (c.close - minP) / range) * usableH;
    const up = c.close >= c.open;
    const top = Math.min(openY, closeY);
    const h = Math.max(1, Math.abs(closeY - openY));
    return { cx, x: cx - bodyW / 2, y: top, w: bodyW, h, highY, lowY, up };
  });
  return { paths, minP, maxP };
}

function fmt(v: number): string {
  if (v > 100) return v.toFixed(2);
  return v.toFixed(5);
}
