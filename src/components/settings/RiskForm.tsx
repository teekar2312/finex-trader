"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Loader2, Save, Sparkles, ShieldCheck } from "lucide-react";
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
  const setBool = (k: keyof RiskConfig, v: boolean) => setForm((f) => ({ ...f, [k]: v }));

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

        {/* Advanced protections: BE, equity kill, news tighten, strategy cooldown */}
        <div className="rounded-md border border-border p-3 space-y-4">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span className="dm-text-base font-medium">Proteksi Lanjutan (otomatis)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="dm-text-sm">Auto Break-Even</Label>
                <Switch
                  checked={form.beEnabled !== false}
                  onCheckedChange={(v) => setBool("beEnabled", v)}
                  aria-label="Auto break-even"
                />
              </div>
              <p className="dm-text-xs text-muted-foreground leading-snug">
                Loop bridge 5 detik: SL digeser ke entry+offset begitu profit mencapai trigger.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="Trigger (pips)" value={form.beTriggerPips ?? 10} step={1} onChange={(v) => set("beTriggerPips", v)} />
                <NumField label="Offset (pips)" value={form.beOffsetPips ?? 1} step={0.5} onChange={(v) => set("beOffsetPips", v)} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="dm-text-sm">Equity Kill Switch (auto)</Label>
                <Switch
                  checked={form.equityKillEnabled !== false}
                  onCheckedChange={(v) => setBool("equityKillEnabled", v)}
                  aria-label="Equity kill switch"
                />
              </div>
              <p className="dm-text-xs text-muted-foreground leading-snug">
                Garis pertahanan terakhir: jika equity live turun melebihi batas dari equity awal hari, kill switch aktif + semua posisi ditutup.
              </p>
              <NumField label="Batas penurunan equity (% dari awal hari)" value={form.equityKillPct ?? 3} step={0.5} onChange={(v) => set("equityKillPct", v)} />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="dm-text-sm">Proteksi Berita (posisi terbuka)</Label>
                <Switch
                  checked={form.newsTightenEnabled !== false}
                  onCheckedChange={(v) => setBool("newsTightenEnabled", v)}
                  aria-label="News tighten"
                />
              </div>
              <p className="dm-text-xs text-muted-foreground leading-snug">
                Beberapa menit sebelum berita high-impact, posisi yang profit dipindahkan ke break-even.
              </p>
              <NumField label="Jendela sebelum berita (menit)" value={form.newsTightenBeforeMin ?? 5} step={1} onChange={(v) => set("newsTightenBeforeMin", v)} />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="dm-text-sm">Strategy Cooldown</Label>
                <Switch
                  checked={form.strategyCooldownEnabled !== false}
                  onCheckedChange={(v) => setBool("strategyCooldownEnabled", v)}
                  aria-label="Strategy cooldown"
                />
              </div>
              <p className="dm-text-xs text-muted-foreground leading-snug">
                Strategi yang mengalami N loss beruntun dalam sehari otomatis di-parkir sampai besok. Order manual tidak diblokir.
              </p>
              <NumField label="Loss beruntun maksimum" value={form.strategyMaxConsecutiveLosses ?? 3} step={1} onChange={(v) => set("strategyMaxConsecutiveLosses", v)} />
            </div>
          </div>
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
