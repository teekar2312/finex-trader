"use client";

import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import type { Candle, Mt5Tick } from "@/types";

const WATCH_SYMBOLS = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"];

interface TickResp { tick: { bid: number; ask: number } | null; mocked?: boolean }
interface CandlesResp { candles: Candle[]; mocked?: boolean }

export function Watchlist() {
  const symbol = useAppStore((s) => s.symbol);
  const setSymbol = useAppStore((s) => s.setSymbol);

  // Fetch all ticks (one query per symbol — kept simple)
  const ticks = useQuery<TickResp[]>({
    queryKey: ["watchlist-ticks"],
    queryFn: async () => {
      const out: TickResp[] = [];
      for (const s of WATCH_SYMBOLS) {
        try {
          const r = await fetch(`/api/mt5/tick?symbol=${s}`);
          out.push((await r.json()) as TickResp);
        } catch {
          out.push({ tick: null });
        }
      }
      return out;
    },
    refetchInterval: 3000,
  });

  // Fetch M5 candles for sparkline (one per symbol)
  const sparks = useQuery<CandlesResp[]>({
    queryKey: ["watchlist-sparks"],
    queryFn: async () => {
      const out: CandlesResp[] = [];
      for (const s of WATCH_SYMBOLS) {
        try {
          const r = await fetch(`/api/mt5/candles?symbol=${s}&tf=M5&count=20`);
          out.push((await r.json()) as CandlesResp);
        } catch {
          out.push({ candles: [] });
        }
      }
      return out;
    },
    refetchInterval: 15000,
  });

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      {WATCH_SYMBOLS.map((sym, i) => {
        const t = ticks.data?.[i];
        const sp = sparks.data?.[i];
        const price = t?.tick ? (t.tick.ask + t.tick.bid) / 2 : 0;
        const candles = sp?.candles ?? [];
        const first = candles[0]?.open ?? 0;
        const changePct = first > 0 ? ((price - first) / first) * 100 : 0;
        const up = changePct >= 0;
        const active = symbol === sym;
        return (
          <button
            key={sym}
            onClick={() => setSymbol(sym)}
            className={cn(
              "rounded-md border bg-card px-3 py-2 text-left transition-colors hover:bg-muted/40",
              active ? "border-primary ring-1 ring-primary/40" : "border-border"
            )}
          >
            <div className="flex items-center justify-between">
              <span className="dm-text-sm font-medium">{sym}</span>
              {active && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
            </div>
            <div className="font-mono dm-text-lg">{price > 0 ? price.toFixed(sym === "USDJPY" ? 3 : sym === "XAUUSD" ? 2 : 5) : "—"}</div>
            <div className="flex items-center justify-between gap-2">
              <span className={cn("dm-text-sm font-mono", up ? "text-success" : "text-destructive")}>
                {up ? "+" : ""}{changePct.toFixed(2)}%
              </span>
              <Sparkline candles={candles} up={up} />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Sparkline({ candles, up }: { candles: Candle[]; up: boolean }) {
  if (candles.length < 2) return <div className="h-5 w-16" />;
  const closes = candles.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const range = max - min || 1;
  const W = 64;
  const H = 20;
  const step = W / (closes.length - 1);
  const pts = closes.map((c, i) => `${i * step},${H - ((c - min) / range) * H}`).join(" ");
  const color = up ? "#16a34a" : "#dc2626";
  return (
    <svg width={W} height={H} className="shrink-0">
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.25} />
    </svg>
  );
}
