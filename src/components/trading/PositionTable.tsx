"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X, RefreshCw, Inbox } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Mt5Position } from "@/types";

interface PositionsData {
  positions: Mt5Position[];
  reachable: boolean;
  error?: string;
}

export function PositionTable({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery<PositionsData>({
    queryKey: ["mt5-positions"],
    queryFn: async () => {
      const res = await fetch("/api/mt5/positions");
      return (await res.json()) as PositionsData;
    },
    refetchInterval: 8000,
  });

  const positions = q.data?.positions ?? [];

  const close = async (ticket: number) => {
    const t = toast.loading(`Closing position ${ticket}...`);
    try {
      const res = await fetch("/api/mt5/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Closed #${ticket}` + (data.profit ? ` (P&L ${data.profit >= 0 ? "+" : ""}${data.profit.toFixed(2)})` : ""), { id: t });
      } else {
        toast.error(data.error || "Close failed", { id: t });
      }
      qc.invalidateQueries({ queryKey: ["mt5-positions"] });
      qc.invalidateQueries({ queryKey: ["risk-status"] });
      qc.invalidateQueries({ queryKey: ["mt5-account"] });
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  const closeAll = async () => {
    if (!confirm("Close ALL open positions? This is irreversible on a REAL account.")) return;
    const t = toast.loading("Closing all positions...");
    try {
      const res = await fetch("/api/mt5/close-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "manual-close-all" }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Closed ${data.closed} positions`, { id: t });
      } else {
        toast.error(data.error || "Close-all failed", { id: t });
      }
      qc.invalidateQueries({ queryKey: ["mt5-positions"] });
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg">Posisi Terbuka / Open Positions</CardTitle>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => q.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            {positions.length > 0 && (
              <Button variant="outline" size="sm" onClick={closeAll} className="text-destructive hover:text-destructive">
                <X className="h-3.5 w-3.5 mr-1" /> Close All
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {!q.data?.reachable && (
          <p className="dm-text-sm text-muted-foreground mb-2">Bridge unreachable - showing no live positions. Connect MT5 to see real data.</p>
        )}
        {positions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <Inbox className="h-8 w-8 mb-2 opacity-50" />
            <span className="dm-text-sm">No open positions</span>
          </div>
        ) : (
          <div className={cn("overflow-x-auto scroll-finx", compact ? "max-h-72" : "max-h-96")}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">Lots</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                  <TableHead className="text-right">SL</TableHead>
                  <TableHead className="text-right">TP</TableHead>
                  <TableHead className="text-right">P&L</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {positions.map((p) => (
                  <TableRow key={p.ticket}>
                    <TableCell className="font-mono dm-text-sm">{p.ticket}</TableCell>
                    <TableCell className="font-medium">{p.symbol}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn(p.type === "BUY" ? "text-success border-success/40" : "text-destructive border-destructive/40")}>
                        {p.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">{p.volume}</TableCell>
                    <TableCell className="text-right font-mono">{p.openPrice}</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">{p.sl || "-"}</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">{p.tp || "-"}</TableCell>
                    <TableCell className={cn("text-right font-mono font-medium", p.profit >= 0 ? "text-success" : "text-destructive")}>
                      {p.profit >= 0 ? "+" : ""}{p.profit.toFixed(2)}
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => close(p.ticket)}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
