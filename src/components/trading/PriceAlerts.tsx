"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, Plus, Trash2, RefreshCw } from "lucide-react";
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
import { cn } from "@/lib/utils";
import type { PriceAlertRow, Settings } from "@/types";

export function PriceAlerts() {
  const qc = useQueryClient();

  const settingsQ = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const pairs = settingsQ.data?.pairs ?? [];

  const q = useQuery<{ alerts: PriceAlertRow[] }>({
    queryKey: ["alerts"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/alerts");
        if (!r.ok) return { alerts: [] };
        return (await r.json()) as { alerts: PriceAlertRow[] };
      } catch {
        return { alerts: [] };
      }
    },
    refetchInterval: 30000,
  });
  const alerts = q.data?.alerts ?? [];

  const [symbol, setSymbol] = useState("XAUUSD");
  const [condition, setCondition] = useState<"ABOVE" | "BELOW">("ABOVE");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");

  const create = async () => {
    const p = Number(price);
    if (!p || p <= 0) {
      toast.error("Enter a valid price");
      return;
    }
    const t = toast.loading("Creating alert...");
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol, condition, price: p, note }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success("Alert created", { id: t });
        setPrice("");
        setNote("");
        qc.invalidateQueries({ queryKey: ["alerts"] });
      } else {
        toast.error(data.error || "Failed", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  const remove = async (id: number) => {
    const t = toast.loading("Deleting alert...");
    try {
      await fetch(`/api/alerts?id=${id}`, { method: "DELETE" });
      toast.success("Deleted", { id: t });
      qc.invalidateQueries({ queryKey: ["alerts"] });
    } catch {
      toast.error("Delete failed", { id: t });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" /> Price Alerts
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={() => q.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {alerts.length === 0 ? (
          <p className="dm-text-sm text-muted-foreground py-3 text-center">No alerts set.</p>
        ) : (
          <div className="space-y-1.5 max-h-72 overflow-y-auto scroll-finx">
            {alerts.map((a) => (
              <div
                key={a.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md border px-3 py-2",
                  a.triggered ? "border-warning/50 bg-warning/10" : "border-border"
                )}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium dm-text-sm">{a.symbol}</span>
                    <Badge variant="outline" className={cn(
                      "dm-text-sm",
                      a.condition === "ABOVE" ? "text-success border-success/40" : "text-destructive border-destructive/40"
                    )}>
                      {a.condition === "ABOVE" ? "↑" : "↓"} {a.price}
                    </Badge>
                    {a.triggered && (
                      <Badge variant="outline" className="dm-text-sm border-warning/50 text-warning bg-warning/10">
                        <BellRing className="h-3 w-3 mr-0.5" /> Triggered
                      </Badge>
                    )}
                  </div>
                  {a.note && <div className="dm-text-sm text-muted-foreground truncate">{a.note}</div>}
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(a.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center gap-1.5 dm-text-sm text-muted-foreground">
            <Plus className="h-3.5 w-3.5" /> New alert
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
              <Label className="dm-text-sm">Condition</Label>
              <Select value={condition} onValueChange={(v) => setCondition(v as "ABOVE" | "BELOW")}>
                <SelectTrigger className="h-8 dm-text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ABOVE">Above</SelectItem>
                  <SelectItem value="BELOW">Below</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Price</Label>
              <Input type="number" step="0.00001" value={price} onChange={(e) => setPrice(e.target.value)} className="h-8 font-mono dm-text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="dm-text-sm">Note</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} className="h-8 dm-text-sm" placeholder="optional" />
            </div>
          </div>
          <Button onClick={create} className="w-full" size="sm">
            <Plus className="h-4 w-4 mr-1" /> Create Alert
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
