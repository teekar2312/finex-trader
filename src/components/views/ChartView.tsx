"use client";

import { ChartPanel } from "@/components/trading/ChartPanel";
import { MultiTimeframe } from "@/components/trading/MultiTimeframe";
import { SessionClock } from "@/components/trading/SessionClock";
import { Mt5Status } from "@/components/trading/Mt5Status";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { useAppStore } from "@/lib/store";
import { useQuery } from "@tanstack/react-query";

export function ChartView() {
  const symbol = useAppStore((s) => s.symbol);
  const setSymbol = useAppStore((s) => s.setSymbol);
  const pairsQ = useQuery<{ pairs: { symbol: string; display: string }[] }>({
    queryKey: ["pairs-light"],
    queryFn: async () => {
      const s = await fetch("/api/settings").then((r) => r.json());
      return { pairs: (s.pairs ?? []).map((p: { symbol: string; display: string }) => ({ symbol: p.symbol, display: p.display })) };
    },
  });
  const tickQ = useQuery<{ tick: { bid: number; ask: number } | null }>({
    queryKey: ["tick", symbol],
    queryFn: async () => (await fetch(`/api/mt5/tick?symbol=${symbol}`)).json(),
    refetchInterval: 4000,
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
      <div className="lg:col-span-3 space-y-4">
        <Card>
          <CardContent className="dm-card flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="dm-text-sm">Symbol</Label>
              <Select value={symbol} onValueChange={setSymbol}>
                <SelectTrigger className="w-[160px] h-9 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(pairsQ.data?.pairs ?? []).map((p) => (
                    <SelectItem key={p.symbol} value={p.symbol}>{p.display}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Bid</Label>
              <div className="font-mono dm-text-lg text-destructive">{tickQ.data?.tick?.bid?.toFixed(5) ?? "—"}</div>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Ask</Label>
              <div className="font-mono dm-text-lg text-success">{tickQ.data?.tick?.ask?.toFixed(5) ?? "—"}</div>
            </div>
          </CardContent>
        </Card>

        <Tabs defaultValue="single">
          <TabsList>
            <TabsTrigger value="single">Single TF</TabsTrigger>
            <TabsTrigger value="multi">Multi-Timeframe</TabsTrigger>
          </TabsList>
          <TabsContent value="single" className="mt-3">
            <ChartPanel height={520} />
          </TabsContent>
          <TabsContent value="multi" className="mt-3">
            <MultiTimeframe />
          </TabsContent>
        </Tabs>

        <SessionClock />
      </div>
      <div className="space-y-4">
        <Mt5Status />
      </div>
    </div>
  );
}
