"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, Trash2, Plus, RefreshCw, Clock } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useKillSwitch } from "@/hooks/useKillSwitch";
import type { PendingOrderRow, PendingOrderType, Settings } from "@/types";

const ORDER_TYPES: { id: PendingOrderType; label: string }[] = [
  { id: "BUY_STOP", label: "Buy Stop" },
  { id: "SELL_STOP", label: "Sell Stop" },
  { id: "BUY_LIMIT", label: "Buy Limit" },
  { id: "SELL_LIMIT", label: "Sell Limit" },
];

interface PendingData {
  orders: PendingOrderRow[];
  reachable?: boolean;
}

export function PendingOrders() {
  const qc = useQueryClient();
  const { active: killActive } = useKillSwitch();

  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const pairs = settingsQ.data?.pairs ?? [];

  const q = useQuery<PendingData>({
    queryKey: ["mt5-pending-orders"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/mt5/pending-orders");
        if (!res.ok) return { orders: [] };
        return (await res.json()) as PendingData;
      } catch {
        return { orders: [] };
      }
    },
    refetchInterval: 15000,
  });

  const orders = q.data?.orders ?? [];

  // New pending order form
  const [symbol, setSymbol] = useState("XAUUSD");
  const [type, setType] = useState<PendingOrderType>("BUY_STOP");
  const [lots, setLots] = useState("0.10");
  const [price, setPrice] = useState("");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [expiration, setExpiration] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (killActive) {
      toast.error("KILL SWITCH active — trading frozen");
      return;
    }
    const priceNum = Number(price);
    if (!priceNum || priceNum <= 0) {
      toast.error("Enter a valid price");
      return;
    }
    const lotsNum = Number(lots);
    if (!lotsNum || lotsNum <= 0) {
      toast.error("Enter valid lots");
      return;
    }
    setSubmitting(true);
    const t = toast.loading(`Placing ${type} ${lotsNum} ${symbol} @ ${priceNum}...`);
    try {
      const res = await fetch("/api/mt5/pending-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          type,
          lots: lotsNum,
          price: priceNum,
          sl: sl ? Number(sl) : 0,
          tp: tp ? Number(tp) : 0,
          expiration: expiration || undefined,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Pending order placed (ticket ${data.ticket})`, { id: t });
        setPrice("");
        setSl("");
        setTp("");
        setExpiration("");
        qc.invalidateQueries({ queryKey: ["mt5-pending-orders"] });
      } else {
        toast.error(data.error || "Failed to place pending order", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async (ticket: number) => {
    if (!confirm(`Cancel pending order #${ticket}?`)) return;
    const t = toast.loading(`Cancelling #${ticket}...`);
    try {
      const res = await fetch(`/api/mt5/pending-order?ticket=${ticket}`, { method: "DELETE" });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Cancelled #${ticket}`, { id: t });
        qc.invalidateQueries({ queryKey: ["mt5-pending-orders"] });
      } else {
        toast.error(data.error || "Cancel failed", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg">Pending Orders</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => q.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-muted-foreground">
            <Inbox className="h-7 w-7 mb-2 opacity-50" />
            <span className="dm-text-sm">No active pending orders</span>
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto scroll-finx">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Lots</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">SL</TableHead>
                  <TableHead className="text-right">TP</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((o) => (
                  <TableRow key={o.ticket}>
                    <TableCell className="font-mono dm-text-sm">{o.ticket}</TableCell>
                    <TableCell className="font-medium">{o.symbol}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          o.type.startsWith("BUY") ? "text-success border-success/40" : "text-destructive border-destructive/40",
                          "dm-text-sm"
                        )}
                      >
                        {o.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">{o.lots}</TableCell>
                    <TableCell className="text-right font-mono">{o.price}</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">{o.sl || "-"}</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">{o.tp || "-"}</TableCell>
                    <TableCell className="dm-text-sm text-muted-foreground">
                      {o.expiration ? new Date(o.expiration).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) : "GTC"}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() => cancel(o.ticket)}
                        title="Cancel"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {/* New pending order form */}
        <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center gap-1.5 dm-text-sm text-muted-foreground">
            <Plus className="h-3.5 w-3.5" /> Place new pending order
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-1">
              <Label className="dm-text-sm">Symbol</Label>
              <Select value={symbol} onValueChange={setSymbol}>
                <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {pairs.map((p) => (
                    <SelectItem key={p.symbol} value={p.symbol}>{p.display}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as PendingOrderType)}>
                <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ORDER_TYPES.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Lots</Label>
              <Input type="number" step="0.01" value={lots} onChange={(e) => setLots(e.target.value)} className="h-8 font-mono dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Price</Label>
              <Input type="number" step="0.00001" value={price} onChange={(e) => setPrice(e.target.value)} className="h-8 font-mono dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">SL</Label>
              <Input type="number" step="0.00001" value={sl} onChange={(e) => setSl(e.target.value)} className="h-8 font-mono dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">TP</Label>
              <Input type="number" step="0.00001" value={tp} onChange={(e) => setTp(e.target.value)} className="h-8 font-mono dm-text-sm" />
            </div>
            <div className="space-y-1 col-span-2">
              <Label className="dm-text-sm flex items-center gap-1"><Clock className="h-3 w-3" /> Expiration</Label>
              <Input type="datetime-local" value={expiration} onChange={(e) => setExpiration(e.target.value)} className="h-8 dm-text-sm" />
            </div>
          </div>
          <Button onClick={submit} disabled={submitting || killActive} className="w-full">
            <Plus className="h-4 w-4 mr-1" /> Place Pending Order
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
