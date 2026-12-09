"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AiSignalCard } from "@/components/trading/AiSignalCard";
import { AiPerformance } from "@/components/trading/AiPerformance";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface SignalRow {
  id: number;
  createdAt: string;
  symbol: string;
  action: string;
  confidence: number;
  entry: number;
  sl: number;
  tp: number;
  lots: number;
  reasoning: string;
  strategy: string;
  provider: string;
  model: string;
  executed: boolean;
  userRating?: "GOOD" | "BAD" | null;
}

export function SignalsView() {
  const qc = useQueryClient();
  const [ratings, setRatings] = useState<Record<number, "GOOD" | "BAD">>({});
  const q = useQuery<{ signals: SignalRow[] }>({
    queryKey: ["signals"],
    queryFn: async () => (await fetch("/api/signals?limit=100")).json(),
    refetchInterval: 30000,
  });
  const signals = q.data?.signals ?? [];

  const sendFeedback = async (signalId: number, provider: string, model: string, rating: "GOOD" | "BAD") => {
    if (ratings[signalId]) return;
    setRatings((r) => ({ ...r, [signalId]: rating }));
    try {
      await fetch("/api/ai/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signalId, provider, model, rating }),
      });
      toast.success(rating === "GOOD" ? "Thanks for the thumbs-up" : "Thanks for the feedback");
      qc.invalidateQueries({ queryKey: ["ai-performance"] });
    } catch {
      // silent
    }
  };

  return (
    <div className="space-y-4">
      <AiPerformance />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-1">
          <AiSignalCard />
        </div>
        <div className="lg:col-span-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="dm-text-lg">AI Signal History</CardTitle>
            </CardHeader>
            <CardContent>
              {signals.length === 0 ? (
                <p className="dm-text-sm text-muted-foreground py-6 text-center">No AI signals yet. Ask the AI panel for a signal.</p>
              ) : (
                <div className="max-h-[36rem] overflow-y-auto scroll-finx space-y-2">
                  {signals.map((s) => {
                    const myRating = ratings[s.id] ?? s.userRating ?? null;
                    return (
                      <div key={s.id} className="rounded-md border border-border p-3">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <Badge className={cn(
                              s.action === "BUY" ? "bg-success text-white" :
                              s.action === "SELL" ? "bg-destructive text-white" :
                              "bg-muted text-muted-foreground"
                            )}>{s.action}</Badge>
                            <span className="font-medium">{s.symbol}</span>
                            <span className="dm-text-sm text-muted-foreground">conf {s.confidence}%</span>
                            {s.executed && (
                              <Badge variant="outline" className="text-success border-success/40 dm-text-sm">executed</Badge>
                            )}
                          </div>
                          <span className="dm-text-sm text-muted-foreground">{new Date(s.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</span>
                        </div>
                        <div className="grid grid-cols-4 gap-2 dm-text-sm font-mono">
                          <div><span className="text-muted-foreground">E:</span> {s.entry || "—"}</div>
                          <div><span className="text-muted-foreground">SL:</span> {s.sl || "—"}</div>
                          <div><span className="text-muted-foreground">TP:</span> {s.tp || "—"}</div>
                          <div><span className="text-muted-foreground">L:</span> {s.lots || "—"}</div>
                        </div>
                        <p className="dm-text-sm text-muted-foreground mt-1 leading-snug">{s.reasoning}</p>
                        <div className="flex items-center justify-between mt-2">
                          <p className="dm-text-sm text-muted-foreground/70">{s.provider} · {s.model} · {s.strategy}</p>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-7 p-0"
                              disabled={!!myRating}
                              onClick={() => sendFeedback(s.id, s.provider, s.model, "GOOD")}
                            >
                              <ThumbsUp className={cn("h-3.5 w-3.5", myRating === "GOOD" && "text-success")} />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-7 p-0"
                              disabled={!!myRating}
                              onClick={() => sendFeedback(s.id, s.provider, s.model, "BAD")}
                            >
                              <ThumbsDown className={cn("h-3.5 w-3.5", myRating === "BAD" && "text-destructive")} />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
