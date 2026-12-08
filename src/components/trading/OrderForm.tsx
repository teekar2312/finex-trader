"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Calculator, Lock } from "lucide-react";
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
import { useAppStore } from "@/lib/store";
import { useSession } from "@/hooks/useSession";
import type { PairConfig, RiskConfig, RiskStatus, Settings } from "@/types";

export function OrderForm() {
  const qc = useQueryClient();
  const symbol = useAppStore((s) => s.symbol);
  const setSymbol = useAppStore((s) => s.setSymbol);
  const tradingMode = useAppStore((s) => s.tradingMode);
  const { data: session } = useSession();

  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const riskQ = useQuery<RiskStatus>({
    queryKey: ["risk-status"],
    queryFn: async () => (await fetch("/api/risk/status")).json() as Promise<RiskStatus>,
    refetchInterval: 15000,
  });
  const tickQ = useQuery<{ tick: { bid: number; ask: number } | null }>({
    queryKey: ["tick", symbol],
    queryFn: async () => (await fetch(`/api/mt5/tick?symbol=${symbol}`)).json(),
    refetchInterval: 5000,
  });

  const pairs = settingsQ.data?.pairs ?? [];
  const risk = settingsQ.data?.risk as RiskConfig | undefined;
  const pair = pairs.find((p) => p.symbol === symbol) ?? pairs[0];

  const [stopPips, setStopPips] = useState<number>(pair?.maxSlPips ?? 15);
  const [manualLots, setManualLots] = useState<string>("");
  const [useManual, setUseManual] = useState(false);
  const [symbolForStop, setSymbolForStop] = useState(symbol);

  // Reset stop pips to the pair default when the symbol changes (render-time reset pattern).
  if (symbol !== symbolForStop) {
    setSymbolForStop(symbol);
    setStopPips(pair?.maxSlPips ?? 15);
    setUseManual(false);
    setManualLots("");
  }

  const equity = riskQ.data?.equity ?? 0;
  // pipSize: forex 5-digit = 0.0001; JPY 3-digit = 0.01; Gold 2-digit = 0.1
  // (kept for future client-side SL/TP preview; not currently rendered)
  const pipSize = pair?.digits === 3 ? 0.01 : pair?.digits === 2 ? 0.1 : 0.0001;
  void pipSize;
  const price = tickQ.data?.tick?.ask ?? 0;

  const computedLots = useMemo(() => {
    if (!pair || equity <= 0 || stopPips <= 0) return 0;
    const mult = riskQ.data?.sizeMultiplier ?? 1;
    const base = (equity * (risk?.riskPercent ?? 0.5)) / 100 / (stopPips * pair.pipValue);
    const adj = base * mult;
    return Math.max(0.01, Math.round(adj * 100) / 100);
  }, [equity, stopPips, pair, risk, riskQ.data?.sizeMultiplier]);

  const lots = useManual ? Number(manualLots) || 0 : computedLots;
  const riskAmount = lots * stopPips * (pair?.pipValue ?? 10);
  const riskPct = equity > 0 ? (riskAmount / equity) * 100 : 0;

  const placeOrder = async (side: "BUY" | "SELL") => {
    if (!session?.tradingAllowed) {
      toast.error(`Trading blocked: ${session?.blockReason ?? "outside session"}`);
      return;
    }
    if (lots <= 0) {
      toast.error("Lot size must be > 0");
      return;
    }
    const t = toast.loading(`Sending ${side} ${lots} ${symbol} (REAL)...`);
    try {
      const res = await fetch("/api/mt5/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          type: side,
          lots,
          stopPips,
          mode: tradingMode,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`${side} ${data.lots} ${symbol} @ ${data.openPrice} (ticket ${data.ticket})`, { id: t });
        qc.invalidateQueries({ queryKey: ["mt5-positions"] });
        qc.invalidateQueries({ queryKey: ["risk-status"] });
        qc.invalidateQueries({ queryKey: ["mt5-account"] });
      } else {
        toast.error(data.error || "Order rejected", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  const blocked = !session?.tradingAllowed;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" />
            Order Form (Manual)
          </CardTitle>
          <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40">
            <Lock className="h-3 w-3 mr-1" /> REAL
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="dm-text-sm">Symbol</Label>
            <Select value={symbol} onValueChange={setSymbol}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {pairs.map((p) => (
                  <SelectItem key={p.symbol} value={p.symbol}>{p.display}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="dm-text-sm">Price (ask)</Label>
            <Input value={price ? price.toFixed(pair?.digits ?? 5) : "—"} readOnly className="font-mono h-9" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="dm-text-sm">Stop (pips) — max {pair?.maxSlPips}</Label>
            <Input
              type="number"
              value={stopPips}
              min={1}
              max={pair?.maxSlPips}
              step={0.5}
              onChange={(e) => setStopPips(Number(e.target.value))}
              className="h-9 font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label className="dm-text-sm">Target (pips)</Label>
            <Input value={pair?.targetPips ?? ""} readOnly className="h-9 font-mono text-muted-foreground" />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label className="dm-text-sm">Lots</Label>
            <button
              type="button"
              className="dm-text-sm text-primary hover:underline"
              onClick={() => setUseManual((v) => !v)}
            >
              {useManual ? "use computed" : "override"}
            </button>
          </div>
          <Input
            type="number"
            value={useManual ? manualLots : computedLots.toFixed(2)}
            disabled={!useManual}
            onChange={(e) => setManualLots(e.target.value)}
            className="h-9 font-mono"
          />
          <div className="flex justify-between dm-text-sm text-muted-foreground">
            <span>Risk: {risk?.riskPercent ?? 0.5}% of equity</span>
            <span className={cn(riskPct > (risk?.riskPercent ?? 0.5) * 1.5 ? "text-warning" : "")}>
              ≈ {riskAmount.toFixed(2)} ({riskPct.toFixed(2)}%)
            </span>
          </div>
        </div>

        {riskQ.data && riskQ.data.sizeMultiplier < 1 && (
          <div className="rounded-md bg-warning/10 border border-warning/30 px-3 py-1.5 dm-text-sm text-warning">
            Drawdown ladder: size ×{riskQ.data.sizeMultiplier}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button
            className="bg-success hover:bg-success/90 text-white"
            onClick={() => placeOrder("BUY")}
            disabled={blocked || lots <= 0}
          >
            <ArrowUp className="h-4 w-4 mr-1" /> BUY
          </Button>
          <Button
            className="bg-destructive hover:bg-destructive/90 text-white"
            onClick={() => placeOrder("SELL")}
            disabled={blocked || lots <= 0}
          >
            <ArrowDown className="h-4 w-4 mr-1" /> SELL
          </Button>
        </div>

        {blocked && (
          <div className="rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2 dm-text-sm text-destructive">
            Trading blocked: {session?.blockReason ?? "outside active session"}
          </div>
        )}
        <p className="dm-text-sm text-muted-foreground leading-snug">
          Server enforces session, daily stop, leverage, margin & aggregate-risk guards before sending to MT5.
        </p>
      </CardContent>
    </Card>
  );
}
