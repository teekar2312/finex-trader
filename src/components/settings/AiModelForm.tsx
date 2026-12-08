"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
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
import { Loader2, Save } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import type { DisplayMode, TradingMode } from "@/types";

export function AiModelForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    groqDefaultModel: settings?.groqDefaultModel ?? "llama-3.3-70b-versatile",
    ollamaDefaultModel: settings?.ollamaDefaultModel ?? "llama3.1:8b",
    tradingMode: (settings?.tradingMode ?? "manual") as TradingMode,
    displayMode: (settings?.displayMode ?? "compact") as DisplayMode,
  });

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setForm({
      groqDefaultModel: settings.groqDefaultModel,
      ollamaDefaultModel: settings.ollamaDefaultModel,
      tradingMode: settings.tradingMode,
      displayMode: settings.displayMode,
    });
    setSynced(true);
  }

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save(form);
      if (res.ok) toast.success("AI model & UI defaults saved");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg">AI Models & UI Defaults</CardTitle>
        <CardDescription>Default models per provider and the app's trading/display mode. Models are also editable per request in the AI panel.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="dm-text-sm">Groq default model</Label>
            <Input value={form.groqDefaultModel} onChange={(e) => setForm((f) => ({ ...f, groqDefaultModel: e.target.value }))} className="h-9 font-mono dm-text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="dm-text-sm">Ollama default model</Label>
            <Input value={form.ollamaDefaultModel} onChange={(e) => setForm((f) => ({ ...f, ollamaDefaultModel: e.target.value }))} className="h-9 font-mono dm-text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="dm-text-sm">Trading mode</Label>
            <Select value={form.tradingMode} onValueChange={(v) => setForm((f) => ({ ...f, tradingMode: v as TradingMode }))}>
              <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="manual">Manual</SelectItem>
                <SelectItem value="semi-auto">Semi-Auto</SelectItem>
                <SelectItem value="full-auto">Full-Auto</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="dm-text-sm">Display mode</Label>
            <Select value={form.displayMode} onValueChange={(v) => setForm((f) => ({ ...f, displayMode: v as DisplayMode }))}>
              <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="compact">Compact</SelectItem>
                <SelectItem value="dense">Dense</SelectItem>
                <SelectItem value="minimal">Minimal</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Defaults
        </Button>
      </CardContent>
    </Card>
  );
}
