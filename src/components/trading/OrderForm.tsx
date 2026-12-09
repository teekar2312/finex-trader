"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Calculator, Lock, ShieldCheck, KeyRound, Loader2 } from "lucide-react";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { useSession } from "@/hooks/useSession";
import { useKillSwitch } from "@/hooks/useKillSwitch";
import type { PairConfig, RiskConfig, RiskStatus, Settings } from "@/types";

interface OrderConfirm {
  side: "BUY" | "SELL";
  lots: number;
  entry: number;
  sl: number;
  tp: number;
  stopPips: number;
  targetPips: number;
  riskAmount: number;
  riskPct: number;
  reward: number;
  rr: string;
  marginReq: number;
  pipValue: number;
}

export function OrderForm() {
  const qc = useQueryClient();
  const symbol = useAppStore((s) => s.symbol);
  const setSymbol = useAppStore((s) => s.setSymbol);
  const tradingMode = useAppStore((s) => s.tradingMode);
  const { data: session } = useSession();
  const { active: killActive } = useKillSwitch();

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
  const pinQ = useQuery<{ hasPin: boolean }>({
    queryKey: ["pin"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/pin");
        if (!r.ok) return { hasPin: false };
        return (await r.json()) as { hasPin: boolean };
      } catch {
        return { hasPin: false };
      }
    },
  });
  const accountQ = useQuery<{ account: { leverage: number; equity: number } | null }>({
    queryKey: ["mt5-account"],
    queryFn: async () => (await fetch("/api/mt5/account")).json(),
    refetchInterval: 20000,
  });

  const pairs = settingsQ.data?.pairs ?? [];
  const risk = settingsQ.data?.risk as RiskConfig | undefined;
  const pair = pairs.find((p) => p.symbol === symbol) ?? pairs[0];

  const [stopPips, setStopPips] = useState<number>(pair?.maxSlPips ?? 15);
  const [manualLots, setManualLots] = useState<string>("");
  const [useManual, setUseManual] = useState(false);
  const [symbolForStop, setSymbolForStop] = useState(symbol);

  // Confirm dialog state
  const [confirm, setConfirm] = useState<OrderConfirm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [armed, setArmed] = useState(false); // anti-impulse: disabled for 2s
  const [pin, setPin] = useState("");
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset stop pips to the pair default when the symbol changes (render-time reset pattern).
  if (symbol !== symbolForStop) {
    setSymbolForStop(symbol);
    setStopPips(pair?.maxSlPips ?? 15);
    setUseManual(false);
    setManualLots("");
    setPin("");
  }

  useEffect(() => {
    return () => {
      if (armTimer.current) clearTimeout(armTimer.current);
    };
  }, []);

  const equity = riskQ.data?.equity ?? 0;
  // pipSize: forex 5-digit = 0.0001; JPY 3-digit = 0.01; Gold 2-digit = 0.1
  const pipSize = pair?.digits === 3 ? 0.01 : pair?.digits === 2 ? 0.1 : 0.0001;
  const price = tickQ.data?.tick?.ask ?? 0;
  const targetPips = pair?.targetPips ?? 0;
  const pipValue = pair?.pipValue ?? 10;

  const computedLots = useMemo(() => {
    if (!pair || equity <= 0 || stopPips <= 0) return 0;
    const mult = riskQ.data?.sizeMultiplier ?? 1;
    const base = (equity * (risk?.riskPercent ?? 0.5)) / 100 / (stopPips * pair.pipValue);
    const adj = base * mult;
    return Math.max(0.01, Math.round(adj * 100) / 100);
  }, [equity, stopPips, pair, risk, riskQ.data?.sizeMultiplier]);

  const lots = useManual ? Number(manualLots) || 0 : computedLots;
  const riskAmount = lots * stopPips * pipValue;
  const riskPct = equity > 0 ? (riskAmount / equity) * 100 : 0;
  const reward = lots * targetPips * pipValue;
  const rr = stopPips > 0 ? (targetPips / stopPips).toFixed(2) : "—";
  const leverage = accountQ.data?.account?.leverage ?? 100;
  const notional = price > 0 ? price * lots * (pair?.symbol.includes("XAU") ? 100 : 100_000) : 0;
  const marginReq = leverage > 0 ? notional / leverage : 0;

  const confirmOrders = settingsQ.data?.confirmOrders !== false; // default true

  const doPlaceOrder = async (side: "BUY" | "SELL") => {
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
          pin: pin || undefined,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`${side} ${data.lots} ${symbol} @ ${data.openPrice} (ticket ${data.ticket})`, { id: t });
        qc.invalidateQueries({ queryKey: ["mt5-positions"] });
        qc.invalidateQueries({ queryKey: ["risk-status"] });
        qc.invalidateQueries({ queryKey: ["mt5-account"] });
        setPin("");
      } else {
        toast.error(data.error || "Order rejected", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  const placeOrder = (side: "BUY" | "SELL") => {
    if (!session?.tradingAllowed) {
      toast.error(`Trading blocked: ${session?.blockReason ?? "outside session"}`);
      return;
    }
    if (killActive) {
      toast.error("KILL SWITCH active — all trading frozen. Release it first.");
      return;
    }
    if (lots <= 0) {
      toast.error("Lot size must be > 0");
      return;
    }

    // If confirmation disabled in settings, execute directly.
    if (!confirmOrders) {
      doPlaceOrder(side);
      return;
    }

    const entryGuess = price > 0 ? (side === "BUY" ? price : tickQ.data?.tick?.bid ?? price) : 0;
    const sl = side === "BUY" ? entryGuess - stopPips * pipSize : entryGuess + stopPips * pipSize;
    const tp = side === "BUY" ? entryGuess + targetPips * pipSize : entryGuess - targetPips * pipSize;

    setConfirm({
      side,
      lots,
      entry: entryGuess,
      sl,
      tp,
      stopPips,
      targetPips,
      riskAmount,
      riskPct,
      reward,
      rr,
      marginReq,
      pipValue,
    });
    setConfirmOpen(true);
    // Anti-impulse: disable Execute for 2 seconds.
    setArmed(false);
    if (armTimer.current) clearTimeout(armTimer.current);
    armTimer.current = setTimeout(() => setArmed(true), 2000);
  };

  const confirmExecute = () => {
    if (!confirm) return;
    if (pinQ.data?.hasPin && pin.length < 4) {
      toast.error("PIN required: enter 4-digit PIN to execute");
      return;
    }
    setConfirmOpen(false);
    doPlaceOrder(confirm.side);
  };

  const blocked = !session?.tradingAllowed;
  const fmtPrice = (v: number) => (v ? v.toFixed(pair?.digits ?? 5) : "—");
  const fmtMoney = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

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

        {/* Order Ticket Preview (Task 5) */}
        <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 dm-text-sm text-muted-foreground">
            <Calculator className="h-3.5 w-3.5" /> Order Ticket Preview
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 dm-text-sm font-mono">
            <PreviewRow label="R:R" value={rr} />
            <PreviewRow label="Pip value" value={`$${pipValue.toFixed(2)}`} />
            <PreviewRow label="Risk" value={fmtMoney(riskAmount)} tone={riskPct > (risk?.riskPercent ?? 0.5) * 1.5 ? "warn" : "neutral"} />
            <PreviewRow label="Reward" value={fmtMoney(reward)} tone="ok" />
            <PreviewRow label="Margin req" value={fmtMoney(marginReq)} />
            <PreviewRow label="Risk %" value={`${riskPct.toFixed(2)}%`} tone={riskPct > (risk?.riskPercent ?? 0.5) * 1.5 ? "warn" : "neutral"} />
          </div>
        </div>

        {riskQ.data && riskQ.data.sizeMultiplier < 1 && (
          <div className="rounded-md bg-warning/10 border border-warning/30 px-3 py-1.5 dm-text-sm text-warning">
            Drawdown ladder: size ×{riskQ.data.sizeMultiplier}
          </div>
        )}

        {killActive && (
          <div className="rounded-md bg-destructive/10 border border-destructive/40 px-3 py-2 dm-text-sm text-destructive font-medium animate-pulse">
            KILL SWITCH ACTIVE — trading frozen
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button
            data-hotkey="order-buy"
            className="bg-success hover:bg-success/90 text-white"
            onClick={() => placeOrder("BUY")}
            disabled={blocked || lots <= 0 || killActive}
          >
            <ArrowUp className="h-4 w-4 mr-1" /> BUY
          </Button>
          <Button
            data-hotkey="order-sell"
            className="bg-destructive hover:bg-destructive/90 text-white"
            onClick={() => placeOrder("SELL")}
            disabled={blocked || lots <= 0 || killActive}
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

      {/* Confirmation Dialog */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldCheck className="h-5 w-5" />
              Konfirmasi Order REAL
            </AlertDialogTitle>
            <AlertDialogDescription>
              Review every detail before executing on your REAL account. The Execute button is disabled for 2 seconds (anti-impulse).
            </AlertDialogDescription>
          </AlertDialogHeader>

          {confirm && (
            <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1 dm-text-sm font-mono">
              <ConfirmRow label="Side" value={
                <Badge className={confirm.side === "BUY" ? "bg-success text-white" : "bg-destructive text-white"}>
                  {confirm.side} {confirm.lots} lots {symbol}
                </Badge>
              } />
              <ConfirmRow label="Entry" value={fmtPrice(confirm.entry)} />
              <ConfirmRow label="SL" value={`${fmtPrice(confirm.sl)} (${confirm.stopPips} pips)`} />
              <ConfirmRow label="TP" value={`${fmtPrice(confirm.tp)} (${confirm.targetPips} pips)`} />
              <ConfirmRow label="Risk" value={`${fmtMoney(confirm.riskAmount)} (${confirm.riskPct.toFixed(2)}% of equity)`} tone="warn" />
              <ConfirmRow label="Reward" value={fmtMoney(confirm.reward)} tone="ok" />
              <ConfirmRow label="R:R" value={`1:${confirm.rr}`} />
              <ConfirmRow label="Margin req" value={fmtMoney(confirm.marginReq)} />
            </div>
          )}

          {pinQ.data?.hasPin && (
            <div className="space-y-1">
              <Label htmlFor="order-pin" className="dm-text-sm flex items-center gap-1">
                <KeyRound className="h-3.5 w-3.5" /> PIN (4-digit)
              </Label>
              <Input
                id="order-pin"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="h-9 font-mono tracking-widest text-center"
              />
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={cn(
                confirm?.side === "BUY" ? "bg-success text-white hover:bg-success/90" : "bg-destructive text-white hover:bg-destructive/90",
                !armed && "opacity-50 pointer-events-none"
              )}
              disabled={!armed || (pinQ.data?.hasPin && pin.length < 4)}
              onClick={confirmExecute}
            >
              {armed ? (
                <>
                  {confirm?.side === "BUY" ? <ArrowUp className="h-4 w-4 mr-1" /> : <ArrowDown className="h-4 w-4 mr-1" />}
                  Execute {confirm?.side} {confirm?.lots} {symbol}
                </>
              ) : (
                <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Arming ({2}s)...</>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function PreviewRow({ label, value, tone = "neutral" }: { label: string; value: string; tone?: "ok" | "warn" | "neutral" }) {
  const color = tone === "ok" ? "text-success" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={color}>{value}</span>
    </div>
  );
}

function ConfirmRow({ label, value, tone = "neutral" }: { label: string; value: React.ReactNode; tone?: "ok" | "warn" | "neutral" }) {
  const color = tone === "ok" ? "text-success" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className={color}>{value}</span>
    </div>
  );
}
