"use client";

import { useQuery } from "@tanstack/react-query";
import { AiSignalCard } from "@/components/trading/AiSignalCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
}

export function SignalsView() {
  const q = useQuery<{ signals: SignalRow[] }>({
    queryKey: ["signals"],
    queryFn: async () => (await fetch("/api/signals?limit=100")).json(),
    refetchInterval: 30000,
  });
  const signals = q.data?.signals ?? [];

  return (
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
                {signals.map((s) => (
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
                    <p className="dm-text-sm text-muted-foreground/70 mt-1">{s.provider} · {s.model} · {s.strategy}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
