"use client";

import { useQuery } from "@tanstack/react-query";
import { PositionTable } from "@/components/trading/PositionTable";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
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
}

export function PositionsView() {
  const historyQ = useQuery<{ trades: TradeRow[] }>({
    queryKey: ["trades-closed"],
    queryFn: async () => (await fetch("/api/trades?status=CLOSED&limit=100")).json(),
    refetchInterval: 20000,
  });
  const trades = historyQ.data?.trades ?? [];

  return (
    <div className="space-y-4">
      <PositionTable />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="dm-text-lg">Trade History (Closed)</CardTitle>
        </CardHeader>
        <CardContent>
          {trades.length === 0 ? (
            <p className="dm-text-sm text-muted-foreground py-6 text-center">No closed trades yet.</p>
          ) : (
            <div className="max-h-[28rem] overflow-y-auto scroll-finx">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ticket</TableHead>
                    <TableHead>Symbol</TableHead>
                    <TableHead>Side</TableHead>
                    <TableHead className="text-right">Lots</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                    <TableHead className="text-right">Close</TableHead>
                    <TableHead>Opened</TableHead>
                    <TableHead>Closed</TableHead>
                    <TableHead className="text-right">P&L</TableHead>
                    <TableHead>Strategy</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {trades.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono dm-text-sm">{t.ticket}</TableCell>
                      <TableCell className="font-medium">{t.symbol}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn(t.type === "BUY" ? "text-success border-success/40" : "text-destructive border-destructive/40")}>{t.type}</Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono">{t.lots}</TableCell>
                      <TableCell className="text-right font-mono">{t.openPrice}</TableCell>
                      <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">{t.closePrice ?? "—"}</TableCell>
                      <TableCell className="dm-text-sm text-muted-foreground">{new Date(t.openTime).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</TableCell>
                      <TableCell className="dm-text-sm text-muted-foreground">{t.closeTime ? new Date(t.closeTime).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) : "—"}</TableCell>
                      <TableCell className={cn("text-right font-mono font-medium", (t.profit ?? 0) >= 0 ? "text-success" : "text-destructive")}>
                        {(t.profit ?? 0) >= 0 ? "+" : ""}{(t.profit ?? 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="dm-text-sm text-muted-foreground">{t.strategy ?? "—"}{t.aiProvider ? ` (${t.aiProvider})` : ""}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
