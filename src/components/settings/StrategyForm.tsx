"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Loader2, Save } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import type { PairConfig, StrategyConfig } from "@/types";

const STRATEGY_DOCS: Record<string, string> = {
  breakout15: "Strategi B - Wait 15 min post-news, mark M15 candle high/low, breakout entry.",
  "fade-spike": "Strategi A - Counter-trend after spike hits S/R + RSI/Stochastic extreme, target 10-15 pips.",
  "trend-follow": "EMA 9/21 crossover + ATR filter, for non-news periods.",
  "news-only": "Only trade when high-impact USD news from Tiingo. Applies Tiga Angka Emas logic.",
};

export function StrategyForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [strategies, setStrategies] = useState<StrategyConfig[]>(settings?.strategies ?? []);
  const [pairs, setPairs] = useState<PairConfig[]>(settings?.pairs ?? []);

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setStrategies(settings.strategies);
    setPairs(settings.pairs);
    setSynced(true);
  }

  const toggleStrategy = (id: string) =>
    setStrategies((arr) => arr.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));

  const setPair = (symbol: string, patch: Partial<PairConfig>) =>
    setPairs((arr) => arr.map((p) => (p.symbol === symbol ? { ...p, ...patch } : p)));

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save({ strategies, pairs });
      if (res.ok) toast.success("Strategies & pairs saved");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg">Strategies & Pairs</CardTitle>
        <CardDescription>Toggle strategies (multi-select active) and edit per-pair target/SL pips.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <h4 className="dm-text-sm font-medium text-muted-foreground uppercase tracking-wide">Strategies</h4>
          {strategies.map((s) => (
            <div key={s.id} className="flex items-start justify-between gap-3 rounded-md border border-border p-3">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="dm-text-base font-medium">{s.name}</span>
                  {s.enabled ? <Badge variant="outline" className="text-success border-success/40">active</Badge> : <Badge variant="outline" className="text-muted-foreground">off</Badge>}
                </div>
                <p className="dm-text-sm text-muted-foreground mt-0.5">{STRATEGY_DOCS[s.id]}</p>
              </div>
              <Switch checked={s.enabled} onCheckedChange={() => toggleStrategy(s.id)} />
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <h4 className="dm-text-sm font-medium text-muted-foreground uppercase tracking-wide">Pairs (per-pair scalper params)</h4>
          <div className="overflow-x-auto scroll-finx">
            <table className="w-full dm-text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 pr-3">Symbol</th>
                  <th className="py-2 px-2">Active</th>
                  <th className="py-2 px-2">Target (pips)</th>
                  <th className="py-2 px-2">Max SL (pips)</th>
                  <th className="py-2 px-2">Pip value</th>
                  <th className="py-2 px-2">Digits</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p) => (
                  <tr key={p.symbol} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-medium">{p.display}</td>
                    <td className="py-2 px-2"><Switch checked={p.active} onCheckedChange={(v) => setPair(p.symbol, { active: v })} /></td>
                    <td className="py-2 px-2">
                      <Input type="number" value={p.targetPips} onChange={(e) => setPair(p.symbol, { targetPips: Number(e.target.value) })} className="h-8 w-20 font-mono dm-text-sm" />
                    </td>
                    <td className="py-2 px-2">
                      <Input type="number" value={p.maxSlPips} onChange={(e) => setPair(p.symbol, { maxSlPips: Number(e.target.value) })} className="h-8 w-20 font-mono dm-text-sm" />
                    </td>
                    <td className="py-2 px-2">
                      <Input type="number" step={0.1} value={p.pipValue} onChange={(e) => setPair(p.symbol, { pipValue: Number(e.target.value) })} className="h-8 w-20 font-mono dm-text-sm" />
                    </td>
                    <td className="py-2 px-2">
                      <Input type="number" value={p.digits} onChange={(e) => setPair(p.symbol, { digits: Number(e.target.value) })} className="h-8 w-16 font-mono dm-text-sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Strategies & Pairs
        </Button>
      </CardContent>
    </Card>
  );
}
