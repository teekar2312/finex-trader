"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PositionTable } from "@/components/trading/PositionTable";
import { PendingOrders } from "@/components/trading/PendingOrders";
import { TradeJournal } from "@/components/trading/TradeJournal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";

interface TradeRow {
  id: number;
  ticket: number;
  symbol: string;
  type: string;
  lots: number;
  openPrice: number;
  closePrice: number | null;
  sl: number;
  tp: number;
  openTime: string;
  closeTime: string | null;
  profit: number | null;
  status: string;
  strategy: string | null;
  aiProvider: string | null;
  aiModel: string | null;
  tags?: string | null;
}

export function PositionsView() {
  const [journalTicket, setJournalTicket] = useState<number | null>(null);
  const [journalSymbol, setJournalSymbol] = useState<string>("");
  const [journalOpen, setJournalOpen] = useState(false);
  const [tagFilter, setTagFilter] = useState<string>("ALL");

  const historyQ = useQuery<{ trades: TradeRow[] }>({
    queryKey: ["trades-closed"],
    queryFn: async () => (await fetch("/api/trades?status=CLOSED&limit=100")).json(),
    refetchInterval: 20000,
  });
  const trades = historyQ.data?.trades ?? [];

  // Build tag dropdown
  const allTags = Array.from(
    new Set(trades.flatMap((t) => (t.tags ?? "").split(",").map((s) => s.trim()).filter(Boolean)))
  ).sort();
  const filteredTrades = tagFilter === "ALL" ? trades : trades.filter((t) => (t.tags ?? "").toLowerCase().includes(tagFilter.toLowerCase()));

  const openJournal = (t: TradeRow) => {
    setJournalTicket(t.ticket);
    setJournalSymbol(t.symbol);
    setJournalOpen(true);
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue="open">
        <TabsList>
          <TabsTrigger value="open">Open Positions</TabsTrigger>
          <TabsTrigger value="pending">Pending Orders</TabsTrigger>
        </TabsList>
        <TabsContent value="open" className="mt-3 space-y-4">
          <PositionTable />
        </TabsContent>
        <TabsContent value="pending" className="mt-3 space-y-4">
          <PendingOrders />
        </TabsContent>
      </Tabs>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="dm-text-lg">Trade History (Closed)</CardTitle>
            {allTags.length > 0 && (
              <div className="flex items-center gap-2">
                <Label className="dm-text-sm text-muted-foreground">Filter by tag:</Label>
                <Select value={tagFilter} onValueChange={setTagFilter}>
                  <SelectTrigger className="h-8 w-40 dm-text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All tags</SelectItem>
                    {allTags.map((t) => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {filteredTrades.length === 0 ? (
            <p className="dm-text-sm text-muted-foreground py-6 text-center">No closed trades yet.</p>
          ) : (
            <div className="max-h-[28rem] overflow-y-auto scroll-finx">
              <table className="w-full dm-text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b border-border">
                    <th className="py-2 pr-3">Ticket</th>
                    <th className="py-2 pr-3">Symbol</th>
                    <th className="py-2 pr-3">Side</th>
                    <th className="py-2 pr-3 text-right">Lots</th>
                    <th className="py-2 pr-3 text-right">Open</th>
                    <th className="py-2 pr-3 text-right">Close</th>
                    <th className="py-2 pr-3">Opened</th>
                    <th className="py-2 pr-3">Closed</th>
                    <th className="py-2 pr-3 text-right">P&L</th>
                    <th className="py-2 pr-3">Strategy</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades.map((t) => (
                    <tr key={t.id} className="border-b border-border/60 hover:bg-muted/40">
                      <td className="py-2 pr-3 font-mono dm-text-sm">{t.ticket}</td>
                      <td className="py-2 pr-3 font-medium">{t.symbol}</td>
                      <td className="py-2 pr-3">
                        <Badge variant="outline" className={cn(t.type === "BUY" ? "text-success border-success/40" : "text-destructive border-destructive/40")}>{t.type}</Badge>
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{t.lots}</td>
                      <td className="py-2 pr-3 text-right font-mono">{t.openPrice}</td>
                      <td className="py-2 pr-3 text-right font-mono dm-text-sm text-muted-foreground">{t.closePrice ?? "—"}</td>
                      <td className="py-2 pr-3 dm-text-sm text-muted-foreground">{new Date(t.openTime).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</td>
                      <td className="py-2 pr-3 dm-text-sm text-muted-foreground">{t.closeTime ? new Date(t.closeTime).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) : "—"}</td>
                      <td className={cn("py-2 pr-3 text-right font-mono font-medium", (t.profit ?? 0) >= 0 ? "text-success" : "text-destructive")}>
                        {(t.profit ?? 0) >= 0 ? "+" : ""}{(t.profit ?? 0).toFixed(2)}
                      </td>
                      <td className="py-2 pr-3 dm-text-sm text-muted-foreground">
                        {t.strategy ?? "—"}{t.aiProvider ? ` (${t.aiProvider})` : ""}
                        {t.tags && <div className="text-[11px] text-muted-foreground/70 truncate max-w-[150px]">{t.tags}</div>}
                      </td>
                      <td className="py-2 pr-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7"
                          onClick={() => openJournal(t)}
                          title="Open trade journal"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <TradeJournal
        open={journalOpen}
        onOpenChange={setJournalOpen}
        ticket={journalTicket}
        symbol={journalSymbol}
      />
    </div>
  );
}
