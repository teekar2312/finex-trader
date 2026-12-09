"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Loader2, Save, TrendingDown } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import type { PairConfig } from "@/types";

interface TrailingPair {
  symbol: string;
  trailingPips: number;
  activationPips: number;
}

export function TrailingStopForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [globalEnabled, setGlobalEnabled] = useState(false);
  const [pairs, setPairs] = useState<TrailingPair[]>([]);

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setGlobalEnabled(settings.trailingGlobalEnabled ?? false);
    const configured = settings.trailingPairs ?? [];
    const basePairs: PairConfig[] = settings.pairs ?? [];
    const merged: TrailingPair[] = basePairs
      .filter((p) => p.active)
      .map((p) => {
        const c = configured.find((x) => x.symbol === p.symbol);
        return {
          symbol: p.symbol,
          trailingPips: c?.trailingPips ?? Math.max(5, Math.round(p.maxSlPips * 0.5)),
          activationPips: c?.activationPips ?? Math.round(p.targetPips * 0.5),
        };
      });
    setPairs(merged);
    setSynced(true);
  }

  const setPair = (symbol: string, patch: Partial<TrailingPair>) =>
    setPairs((arr) => arr.map((p) => (p.symbol === symbol ? { ...p, ...patch } : p)));

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save({ trailingGlobalEnabled: globalEnabled, trailingPairs: pairs });
      if (res.ok) toast.success("Trailing stop settings saved");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg flex items-center gap-2">
          <TrendingDown className="h-4 w-4 text-primary" /> Trailing Stop
        </CardTitle>
        <CardDescription>
          Per-pair trailing-stop configuration. Once price moves {`>`} activation pips in your favour, the SL is trailed
          trailing-pips behind the current price. Toggle positions on/off in the Position Table.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div>
            <Label className="dm-text-base">Enable trailing stop globally</Label>
            <p className="dm-text-sm text-muted-foreground">When off, individual position trailing toggles have no effect.</p>
          </div>
          <Switch checked={globalEnabled} onCheckedChange={setGlobalEnabled} />
        </div>

        <div className="space-y-2">
          <h4 className="dm-text-sm font-medium text-muted-foreground uppercase tracking-wide">Per-pair parameters</h4>
          <div className="overflow-x-auto scroll-finx">
            <table className="w-full dm-text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 pr-3">Symbol</th>
                  <th className="py-2 px-2">Trailing Pips</th>
                  <th className="py-2 px-2">Activation Pips</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p) => (
                  <tr key={p.symbol} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-medium">{p.symbol}</td>
                    <td className="py-2 px-2">
                      <Input
                        type="number"
                        value={p.trailingPips}
                        step={1}
                        onChange={(e) => setPair(p.symbol, { trailingPips: Number(e.target.value) })}
                        className="h-8 w-24 font-mono dm-text-sm"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <Input
                        type="number"
                        value={p.activationPips}
                        step={1}
                        onChange={(e) => setPair(p.symbol, { activationPips: Number(e.target.value) })}
                        className="h-8 w-24 font-mono dm-text-sm"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Trailing Stop Settings
        </Button>
      </CardContent>
    </Card>
  );
}
