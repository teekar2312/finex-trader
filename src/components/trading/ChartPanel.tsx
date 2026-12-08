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

export function ChartPanel({ height = 360 }: { height?: number }) {
  const symbol = useAppStore((s) => s.symbol);
  const [tf, setTf] = useState("M15");
  const [count] = useState(120);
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

  const candles = q.data?.candles ?? [];
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const change = last && prev ? last.close - prev.close : 0;
  const up = change >= 0;

  const { paths, minP, maxP } = useMemo(() => computeLayout(candles, width, height), [candles, width, height]);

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
            <svg width={width} height={height} className="block" role="img" aria-label={`${symbol} ${tf} candlestick chart`}>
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
