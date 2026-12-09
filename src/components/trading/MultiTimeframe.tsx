"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAppStore } from "@/lib/store";
import type { Candle } from "@/types";

const TIMEFRAMES = ["M1", "M5", "M15", "H1"] as const;
type TF = typeof TIMEFRAMES[number];

interface CandlesResp { candles: Candle[]; mocked?: boolean }

export function MultiTimeframe() {
  const symbol = useAppStore((s) => s.symbol);
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg">Multi-Timeframe — {symbol}</CardTitle>
          <Badge variant="outline" className="text-muted-foreground">M1 · M5 · M15 · H1</Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          {TIMEFRAMES.map((tf) => (
            <MiniChart key={tf} symbol={symbol} tf={tf} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function MiniChart({ symbol, tf }: { symbol: string; tf: TF }) {
  const q = useQuery<CandlesResp>({
    queryKey: ["mtf-candles", symbol, tf],
    queryFn: async () => {
      const res = await fetch(`/api/mt5/candles?symbol=${symbol}&tf=${tf}&count=50`);
      return (await res.json()) as CandlesResp;
    },
    refetchInterval: 10000,
  });
  const candles = q.data?.candles ?? [];
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const change = last && prev ? last.close - prev.close : 0;
  const up = change >= 0;

  const paths = useMemo(() => computeLayout(candles, 240, 110), [candles]);

  return (
    <div className="rounded-md border border-border p-2">
      <div className="flex items-center justify-between mb-1">
        <span className="font-medium dm-text-sm">{tf}</span>
        {last && (
          <span className={`font-mono dm-text-sm ${up ? "text-success" : "text-destructive"}`}>
            {last.close}
            <span className="dm-text-sm ml-1">{up ? "+" : ""}{change.toFixed(last.close > 100 ? 2 : 5)}</span>
          </span>
        )}
      </div>
      <svg width="100%" viewBox="0 0 240 110" className="block" role="img" aria-label={`${symbol} ${tf} mini chart`}>
        {paths.map((p, i) => (
          <g key={i} className={p.up ? "finx-candle-up" : "finx-candle-down"}>
            <line x1={p.cx} x2={p.cx} y1={p.highY} y2={p.lowY} strokeWidth={0.75} />
            <rect x={p.x} y={p.y} width={p.w} height={Math.max(1, p.h)} rx={0.5} />
          </g>
        ))}
      </svg>
    </div>
  );
}

function computeLayout(candles: Candle[], width: number, height: number) {
  if (!candles.length) return [];
  const padTop = 6;
  const padBottom = 6;
  const usableH = height - padTop - padBottom;
  const maxP = Math.max(...candles.map((c) => c.high));
  const minP = Math.min(...candles.map((c) => c.low));
  const range = maxP - minP || 1;
  const slot = width / candles.length;
  const bodyW = Math.max(1.5, slot * 0.6);
  return candles.map((c, i) => {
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
}
