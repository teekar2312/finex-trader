"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Send, Check, Bot, Cpu, Layers, Loader2, ShieldCheck, AlertTriangle, ThumbsUp, ThumbsDown } from "lucide-react";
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
import type { AiProvider, AiSignal, Settings, StrategyId } from "@/types";

interface AskResponse {
  ok: boolean;
  signal?: AiSignal;
  provider: AiProvider;
  model: string;
  latencyMs?: number;
  strategy?: StrategyId;
  error?: string;
  signalId?: number;
}

export function AiSignalCard() {
  const qc = useQueryClient();
  const symbol = useAppStore((s) => s.symbol);
  const tradingMode = useAppStore((s) => s.tradingMode);
  const { data: session } = useSession();
  const { active: killActive } = useKillSwitch();

  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const strategies = settingsQ.data?.strategies ?? [];
  const enabledStrategies = strategies.filter((s) => s.enabled);
  const threshold = settingsQ.data?.aiMinConfidence ?? 65;

  const [provider, setProvider] = useState<AiProvider>("groq");
  const [model, setModel] = useState("");
  const [strategy, setStrategy] = useState<StrategyId>("breakout15");
  const [loading, setLoading] = useState(false);
  const [signal, setSignal] = useState<AiSignal | null>(null);
  const [signalId, setSignalId] = useState<number | null>(null);
  const [meta, setMeta] = useState<{ model: string; latency?: number; strategy?: string } | null>(null);

  // Confirmation dialog state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [armed, setArmed] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<"GOOD" | "BAD" | null>(null);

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
    setFeedbackGiven(null);
    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model: effectiveModel, symbol, strategy, mode: tradingMode }),
      });
      const data = (await res.json()) as AskResponse;
      if (data.ok && data.signal) {
        setSignal(data.signal);
        setSignalId(data.signalId ?? null);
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

  const doExecute = async () => {
    if (!signal || signal.action === "HOLD") return;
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
          signalId: signalId ?? undefined,
          mode: tradingMode,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Executed ${signal.action} @ ${data.openPrice} (ticket ${data.ticket})`, { id: t });
        qc.invalidateQueries({ queryKey: ["mt5-positions"] });
        qc.invalidateQueries({ queryKey: ["risk-status"] });
        qc.invalidateQueries({ queryKey: ["ai-performance"] });
      } else {
        toast.error(data.error || "Execution rejected", { id: t });
      }
    } catch {
      toast.error("Execution failed", { id: t });
    }
  };

  const confirmExecute = () => {
    setConfirmOpen(false);
    doExecute();
  };

  const openConfirm = () => {
    if (!signal || signal.action === "HOLD") return;
    if (!session?.tradingAllowed) {
      toast.error("Trading blocked: " + (session?.blockReason ?? "outside session"));
      return;
    }
    if (killActive) {
      toast.error("KILL SWITCH active — trading frozen");
      return;
    }
    // If below threshold in full-auto: warn and reject
    if (signal.confidence < threshold && tradingMode === "full-auto") {
      toast.error(`Auto-rejected in full-auto: confidence ${signal.confidence}% < threshold ${threshold}%`);
      return;
    }
    setConfirmOpen(true);
    setArmed(false);
    setTimeout(() => setArmed(true), 2000);
  };

  const sendFeedback = async (rating: "GOOD" | "BAD") => {
    if (feedbackGiven) return;
    setFeedbackGiven(rating);
    try {
      await fetch("/api/ai/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signalId, provider, model: effectiveModel, rating }),
      });
      toast.success(rating === "GOOD" ? "Thanks for the thumbs-up" : "Thanks for the feedback");
      qc.invalidateQueries({ queryKey: ["ai-performance"] });
    } catch {
      // silent
    }
  };

  const belowThreshold = signal ? signal.confidence < threshold : false;
  const fmtPrice = (v: number) => (v ? v.toFixed(v > 100 ? 2 : 5) : "—");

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
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Badge className={cn(
                signal.action === "BUY" ? "bg-success text-white" :
                signal.action === "SELL" ? "bg-destructive text-white" :
                "bg-muted text-muted-foreground"
              )}>
                {signal.action}
              </Badge>
              <span className="dm-text-sm text-muted-foreground">
                Confidence{" "}
                <span className={cn("font-mono font-semibold", belowThreshold ? "text-destructive" : "text-foreground")}>
                  {signal.confidence}%
                </span>{" "}
                <span className="text-muted-foreground/70">(threshold {threshold}%)</span>
              </span>
            </div>

            {/* Threshold indicator (Task 9) */}
            {belowThreshold && signal.action !== "HOLD" && (
              <div className={cn(
                "rounded-md px-2 py-1.5 dm-text-sm flex items-center gap-1.5",
                tradingMode === "full-auto"
                  ? "bg-destructive/10 border border-destructive/40 text-destructive"
                  : "bg-warning/10 border border-warning/40 text-warning"
              )}>
                <AlertTriangle className="h-3.5 w-3.5" />
                {tradingMode === "full-auto"
                  ? `Auto-reject in full-auto (below threshold ${threshold}%)`
                  : "Below threshold — proceed with caution"}
              </div>
            )}

            <div className="grid grid-cols-4 gap-2 dm-text-sm">
              <Field label="Entry" value={fmtPrice(signal.entry)} />
              <Field label="SL" value={fmtPrice(signal.sl)} />
              <Field label="TP" value={fmtPrice(signal.tp)} />
              <Field label="Lots" value={signal.lots.toString()} />
            </div>
            <p className="dm-text-sm text-muted-foreground leading-snug">{signal.reasoning}</p>
            {meta && (
              <p className="dm-text-sm text-muted-foreground/70">
                {meta.model}{meta.latency ? ` · ${meta.latency}ms` : ""}{meta.strategy ? ` · ${meta.strategy}` : ""}
              </p>
            )}

            {signal.action !== "HOLD" && (
              <>
                <Button
                  onClick={openConfirm}
                  className="w-full"
                  variant="default"
                  disabled={killActive || (belowThreshold && tradingMode === "full-auto")}
                >
                  <Check className="h-4 w-4 mr-1" /> Confirm & Execute ({tradingMode})
                </Button>

                {/* Feedback buttons (Task 8) */}
                <div className="flex items-center gap-2">
                  <span className="dm-text-sm text-muted-foreground mr-1">Was this signal useful?</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!feedbackGiven}
                    onClick={() => sendFeedback("GOOD")}
                    className={cn("h-7", feedbackGiven === "GOOD" && "border-success text-success")}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!feedbackGiven}
                    onClick={() => sendFeedback("BAD")}
                    className={cn("h-7", feedbackGiven === "BAD" && "border-destructive text-destructive")}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {enabledStrategies.length === 0 && (
          <p className="dm-text-sm text-muted-foreground">No strategies enabled. Enable at least one in Settings.</p>
        )}
      </CardContent>

      {/* Confirmation dialog */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldCheck className="h-5 w-5" />
              Konfirmasi Eksekusi Sinyal AI
            </AlertDialogTitle>
            <AlertDialogDescription>
              Review signal details before executing on your REAL account. The Execute button is disabled for 2 seconds.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {signal && (
            <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1 dm-text-sm font-mono">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Side</span>
                <Badge className={signal.action === "BUY" ? "bg-success text-white" : "bg-destructive text-white"}>
                  {signal.action} {signal.lots} lots {symbol}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Entry</span>
                <span>{fmtPrice(signal.entry)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">SL</span>
                <span>{fmtPrice(signal.sl)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">TP</span>
                <span>{fmtPrice(signal.tp)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Confidence</span>
                <span className={belowThreshold ? "text-destructive" : "text-foreground"}>
                  {signal.confidence}% {belowThreshold ? `(below ${threshold}%)` : ""}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Strategy</span>
                <span>{signal.strategy_used}</span>
              </div>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-primary text-white hover:bg-primary/90 disabled:opacity-50 disabled:pointer-events-none"
              disabled={!armed}
              onClick={confirmExecute}
            >
              {armed ? (
                <><Check className="h-4 w-4 mr-1" /> Execute AI Signal</>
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

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-muted-foreground">{label}</div>
      <div className="font-mono">{value}</div>
    </div>
  );
}
