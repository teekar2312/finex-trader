"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Loader2, Save, Sparkles } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import type { RiskConfig } from "@/types";

export function RiskForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<RiskConfig>(settings?.risk ?? {
    riskPercent: 0.5,
    dailyStopPct: 2,
    weeklyStopPct: 5,
    maxLeverage: 5,
    maxMarginUsagePct: 30,
    maxAggregateRiskPct: 4,
    ddHalvePct: -5,
    ddMinPct: -10,
    aiMinConfidence: 65,
  });
  const [aiMin, setAiMin] = useState<number>(settings?.aiMinConfidence ?? 65);

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setForm(settings.risk);
    setAiMin(settings.aiMinConfidence ?? 65);
    setSynced(true);
  }

  const set = (k: keyof RiskConfig, v: number) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save({ risk: form, aiMinConfidence: aiMin });
      if (res.ok) toast.success("Risk parameters saved (scalper preset)");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg">Risk Management (Scalper Preset)</CardTitle>
        <CardDescription>Position sizing: Lots = (Equity × Risk%) / (stop_pips × pip_value). Broker-side stops are mandatory on every order.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <NumField label="Risk per trade (%)" value={form.riskPercent} step={0.1} onChange={(v) => set("riskPercent", v)} />
          <NumField label="Daily stop (%)" value={form.dailyStopPct} step={0.5} onChange={(v) => set("dailyStopPct", v)} />
          <NumField label="Weekly stop (%)" value={form.weeklyStopPct} step={0.5} onChange={(v) => set("weeklyStopPct", v)} />
          <NumField label="Max leverage (x)" value={form.maxLeverage} step={1} onChange={(v) => set("maxLeverage", v)} />
          <NumField label="Max margin usage (%)" value={form.maxMarginUsagePct} step={1} onChange={(v) => set("maxMarginUsagePct", v)} />
          <NumField label="Max aggregate risk (%)" value={form.maxAggregateRiskPct} step={0.5} onChange={(v) => set("maxAggregateRiskPct", v)} />
          <NumField label="DD halve size (%)" value={form.ddHalvePct} step={0.5} onChange={(v) => set("ddHalvePct", v)} />
          <NumField label="DD min size (%)" value={form.ddMinPct} step={0.5} onChange={(v) => set("ddMinPct", v)} />
        </div>
        <div className="rounded-md bg-muted/50 border border-border px-3 py-2 dm-text-sm text-muted-foreground">
          Drawdown ladder: at {form.ddHalvePct}% from peak → size ×0.5; at {form.ddMinPct}% → size ×0.25. No weekend holds. Reduce high-impact news exposure (unless news is the strategy).
        </div>

        {/* AI Min Confidence Threshold */}
        <div className="rounded-md border border-border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <Label className="dm-text-base flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-primary" />
              AI Minimum Confidence Threshold
            </Label>
            <span className="font-mono dm-text-lg font-semibold">{aiMin}%</span>
          </div>
          <Slider
            value={[aiMin]}
            min={0}
            max={100}
            step={5}
            onValueChange={(v) => setAiMin(v[0])}
            aria-label="AI minimum confidence threshold"
          />
          <p className="dm-text-sm text-muted-foreground leading-snug">
            AI signals below this confidence are flagged in the AI Signal card. In full-auto mode they are auto-rejected.
            Default 65%.
          </p>
        </div>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Risk Parameters
        </Button>
      </CardContent>
    </Card>
  );
}

function NumField({ label, value, onChange, step }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <div className="space-y-1">
      <Label className="dm-text-sm">{label}</Label>
      <Input type="number" value={value} step={step} onChange={(e) => onChange(Number(e.target.value))} className="h-9 font-mono dm-text-sm" />
    </div>
  );
}
