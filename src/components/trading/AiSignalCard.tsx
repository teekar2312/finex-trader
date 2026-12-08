"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Send, Check, Bot, Cpu, Layers, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { useSession } from "@/hooks/useSession";
import type { AiProvider, AiSignal, Settings, StrategyId } from "@/types";

interface AskResponse {
  ok: boolean;
  signal?: AiSignal;
  provider: AiProvider;
  model: string;
  latencyMs?: number;
  strategy?: StrategyId;
  error?: string;
}

export function AiSignalCard() {
  const qc = useQueryClient();
  const symbol = useAppStore((s) => s.symbol);
  const tradingMode = useAppStore((s) => s.tradingMode);
  const { data: session } = useSession();

  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const strategies = settingsQ.data?.strategies ?? [];
  const enabledStrategies = strategies.filter((s) => s.enabled);

  const [provider, setProvider] = useState<AiProvider>("groq");
  const [model, setModel] = useState("");
  const [strategy, setStrategy] = useState<StrategyId>("breakout15");
  const [loading, setLoading] = useState(false);
  const [signal, setSignal] = useState<AiSignal | null>(null);
  const [meta, setMeta] = useState<{ model: string; latency?: number; strategy?: string } | null>(null);

  const modelsQ = useQuery<{ models: string[]; reachable?: boolean }>({
    queryKey: ["ai-models", provider],
    queryFn: async () => (await fetch(`/api/ai/models?provider=${provider}`)).json(),
    enabled: !!provider,
  });

  const effectiveModel =
    model ||
    (provider === "groq" ? settingsQ.data?.groqDefaultModel : settingsQ.data?.ollamaDefaultModel) ||
    "";

  const ask = async () => {
    setLoading(true);
    setSignal(null);
    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model: effectiveModel, symbol, strategy, mode: tradingMode }),
      });
      const data = (await res.json()) as AskResponse;
      if (data.ok && data.signal) {
        setSignal(data.signal);
        setMeta({ model: data.model, latency: data.latencyMs, strategy: data.strategy });
        toast.success(`AI: ${data.signal.action} ${symbol} (conf ${data.signal.confidence})`);
      } else {
        toast.error(data.error || "AI request failed");
      }
      qc.invalidateQueries({ queryKey: ["signals"] });
    } catch {
      toast.error("Request failed");
    } finally {
      setLoading(false);
    }
  };

  const confirmExecute = async () => {
    if (!signal || signal.action === "HOLD") return;
    if (!session?.tradingAllowed) {
      toast.error("Trading blocked: " + (session?.blockReason ?? "outside session"));
      return;
    }
    const t = toast.loading(`Executing AI ${signal.action} ${symbol} ${signal.lots} lots...`);
    try {
      const res = await fetch("/api/mt5/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          type: signal.action,
          lots: signal.lots,
          sl: signal.sl,
          tp: signal.tp,
          strategy: signal.strategy_used || strategy,
          aiProvider: provider,
          aiModel: effectiveModel,
          mode: tradingMode,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Executed ${signal.action} @ ${data.openPrice} (ticket ${data.ticket})`, { id: t });
        qc.invalidateQueries({ queryKey: ["mt5-positions"] });
        qc.invalidateQueries({ queryKey: ["risk-status"] });
      } else {
        toast.error(data.error || "Execution rejected", { id: t });
      }
    } catch {
      toast.error("Execution failed", { id: t });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Sinyal AI
          </CardTitle>
          <Badge variant="outline" className="text-muted-foreground">
            {provider === "groq" ? <><Bot className="h-3 w-3 mr-1" />Groq</> :
             provider === "ollama" ? <><Cpu className="h-3 w-3 mr-1" />Ollama</> :
             <><Layers className="h-3 w-3 mr-1" />Ensemble</>}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="dm-text-sm">Provider</Label>
            <Select value={provider} onValueChange={(v) => { setProvider(v as AiProvider); setModel(""); }}>
              <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="groq">Groq (cloud)</SelectItem>
                <SelectItem value="ollama">Ollama (local)</SelectItem>
                <SelectItem value="ensemble">Ensemble</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="dm-text-sm">Strategy</Label>
            <Select value={strategy} onValueChange={(v) => setStrategy(v as StrategyId)}>
              <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {strategies.map((s) => (
                  <SelectItem key={s.id} value={s.id} disabled={!s.enabled}>
                    {s.name}{s.enabled ? "" : " (off)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="dm-text-sm">Model {modelsQ.data?.reachable ? "" : "(defaults shown - no live connection)"}</Label>
          <Input
            list="ai-models-list"
            value={effectiveModel}
            onChange={(e) => setModel(e.target.value)}
            placeholder={provider === "groq" ? "llama-3.3-70b-versatile" : "llama3.1:8b"}
            className="h-8 font-mono dm-text-sm"
          />
          <datalist id="ai-models-list">
            {(modelsQ.data?.models ?? []).map((m) => <option key={m} value={m} />)}
          </datalist>
        </div>

        <Button onClick={ask} disabled={loading} className="w-full">
          {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
          Ask AI for {symbol}
        </Button>

        {signal && (
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <Badge className={cn(
                signal.action === "BUY" ? "bg-success text-white" :
                signal.action === "SELL" ? "bg-destructive text-white" :
                "bg-muted text-muted-foreground"
              )}>
                {signal.action}
              </Badge>
              <span className="dm-text-sm text-muted-foreground">
                Confidence <span className="font-mono font-semibold text-foreground">{signal.confidence}%</span>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 dm-text-sm">
              <Field label="Entry" value={signal.entry} />
              <Field label="SL" value={signal.sl} />
              <Field label="TP" value={signal.tp} />
              <Field label="Lots" value={signal.lots} />
            </div>
            <p className="dm-text-sm text-muted-foreground leading-snug">{signal.reasoning}</p>
            {meta && (
              <p className="dm-text-sm text-muted-foreground/70">
                {meta.model}{meta.latency ? ` · ${meta.latency}ms` : ""}{meta.strategy ? ` · ${meta.strategy}` : ""}
              </p>
            )}
            {signal.action !== "HOLD" && (
              <Button onClick={confirmExecute} className="w-full" variant="default">
                <Check className="h-4 w-4 mr-1" /> Confirm & Execute ({tradingMode})
              </Button>
            )}
          </div>
        )}

        {enabledStrategies.length === 0 && (
          <p className="dm-text-sm text-muted-foreground">No strategies enabled. Enable at least one in Settings.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-muted-foreground">{label}</div>
      <div className="font-mono">{value || "—"}</div>
    </div>
  );
}
