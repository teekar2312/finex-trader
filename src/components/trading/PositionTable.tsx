"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  X, RefreshCw, Inbox, MoreVertical, Pencil, Scissors, TrendingDown, Save, ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { useKillSwitch } from "@/hooks/useKillSwitch";
import type { Mt5Position } from "@/types";

interface PositionsData {
  positions: Mt5Position[];
  reachable: boolean;
  error?: string;
}

interface TrailingMap {
  // ticket -> active
  [ticket: number]: boolean;
}

export function PositionTable({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const selectedTicket = useAppStore((s) => s.selectedTicket);
  const setSelectedTicket = useAppStore((s) => s.setSelectedTicket);
  const { active: killActive } = useKillSwitch();

  const q = useQuery<PositionsData>({
    queryKey: ["mt5-positions"],
    queryFn: async () => {
      const res = await fetch("/api/mt5/positions");
      return (await res.json()) as PositionsData;
    },
    refetchInterval: 8000,
  });
  const trailingQ = useQuery<{ trailing: Record<string, boolean> }>({
    queryKey: ["trailing-map"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/mt5/set-trailing?map=1");
        if (!res.ok) return { trailing: {} };
        return (await res.json()) as { trailing: Record<string, boolean> };
      } catch {
        return { trailing: {} };
      }
    },
    refetchInterval: 15000,
  });

  const positions = q.data?.positions ?? [];

  // Sync open-positions count to sessionStorage so the beforeunload handler in
  // Providers.tsx can warn the user before closing/leaving the tab on a REAL account.
  useEffect(() => {
    try {
      sessionStorage.setItem("open-positions-count", String(positions.length));
    } catch {
      // sessionStorage unavailable; skip silently.
    }
  }, [positions.length]);
  const trailingMap: TrailingMap = (() => {
    const out: TrailingMap = {};
    for (const [k, v] of Object.entries(trailingQ.data?.trailing ?? {})) {
      out[Number(k)] = !!v;
    }
    return out;
  })();

  const [editTicket, setEditTicket] = useState<number | null>(null);
  const [editSl, setEditSl] = useState("");
  const [editTp, setEditTp] = useState("");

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
        if (selectedTicket === ticket) setSelectedTicket(null);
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
        setSelectedTicket(null);
      } else {
        toast.error(data.error || "Close-all failed", { id: t });
      }
      qc.invalidateQueries({ queryKey: ["mt5-positions"] });
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  const partialClose = async (ticket: number, pct: number) => {
    const pos = positions.find((p) => p.ticket === ticket);
    if (!pos) return;
    const vol = Math.max(0.01, Math.round(pos.volume * pct * 100) / 100);
    const t = toast.loading(`Partial close ${pct * 100}% (${vol} lots) of #${ticket}...`);
    try {
      const res = await fetch("/api/mt5/partial-close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, volume: vol }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Partial-closed ${vol} lots of #${ticket}`, { id: t });
      } else {
        toast.error(data.error || "Partial close failed", { id: t });
      }
      qc.invalidateQueries({ queryKey: ["mt5-positions"] });
      qc.invalidateQueries({ queryKey: ["risk-status"] });
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  const setTrailing = async (ticket: number, active: boolean) => {
    // Optimistic update
    qc.setQueryData<{ trailing: Record<string, boolean> }>(["trailing-map"], (old) => ({
      trailing: { ...(old?.trailing ?? {}), [String(ticket)]: active },
    }));
    try {
      await fetch("/api/mt5/set-trailing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, active }),
      });
      toast.success(active ? `Trailing enabled for #${ticket}` : `Trailing disabled for #${ticket}`);
    } catch {
      toast.error("Failed to update trailing");
      qc.invalidateQueries({ queryKey: ["trailing-map"] });
    }
  };

  const startEdit = (p: Mt5Position) => {
    setEditTicket(p.ticket);
    setEditSl(p.sl ? String(p.sl) : "");
    setEditTp(p.tp ? String(p.tp) : "");
  };

  const saveEdit = async (ticket: number) => {
    const t = toast.loading(`Modifying SL/TP for #${ticket}...`);
    try {
      const res = await fetch("/api/mt5/modify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, sl: Number(editSl) || 0, tp: Number(editTp) || 0 }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Modified #${ticket}`, { id: t });
        setEditTicket(null);
      } else {
        toast.error(data.error || "Modify failed", { id: t });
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
              <Button
                data-hotkey="close-all"
                variant="outline"
                size="sm"
                onClick={closeAll}
                className="text-destructive hover:text-destructive"
                disabled={killActive}
              >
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
                  <TableHead></TableHead>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">Lots</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                  <TableHead className="text-right">SL</TableHead>
                  <TableHead className="text-right">TP</TableHead>
                  <TableHead className="text-right">P&L</TableHead>
                  <TableHead>Trailing</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {positions.map((p) => {
                  const isSel = selectedTicket === p.ticket;
                  const isEditing = editTicket === p.ticket;
                  const trailingOn = !!trailingMap[p.ticket];
                  return (
                    <>
                      <TableRow
                        key={p.ticket}
                        onClick={() => setSelectedTicket(isSel ? null : p.ticket)}
                        className={cn("cursor-pointer", isSel && "bg-primary/5")}
                      >
                        <TableCell className="w-4">
                          <span className={cn("inline-block h-2 w-2 rounded-full", isSel ? "bg-primary" : "bg-transparent")} />
                        </TableCell>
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
                          <Switch
                            checked={trailingOn}
                            onCheckedChange={(v) => setTrailing(p.ticket, v)}
                            aria-label={`Toggle trailing stop for #${p.ticket}`}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={(e) => { e.stopPropagation(); startEdit(p); }}
                              title="Modify SL/TP"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <MoreVertical className="h-3.5 w-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                                <DropdownMenuLabel>Actions #{p.ticket}</DropdownMenuLabel>
                                <DropdownMenuItem onClick={() => startEdit(p)}>
                                  <Pencil className="h-3.5 w-3.5 mr-2" /> Modify SL/TP
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => partialClose(p.ticket, 0.25)}>
                                  <Scissors className="h-3.5 w-3.5 mr-2" /> Partial Close 25%
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => partialClose(p.ticket, 0.50)}>
                                  <Scissors className="h-3.5 w-3.5 mr-2" /> Partial Close 50%
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => partialClose(p.ticket, 0.75)}>
                                  <Scissors className="h-3.5 w-3.5 mr-2" /> Partial Close 75%
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => setTrailing(p.ticket, !trailingOn)}>
                                  <TrendingDown className="h-3.5 w-3.5 mr-2" />
                                  {trailingOn ? "Disable Trailing Stop" : "Set Trailing Stop"}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => close(p.ticket)}
                                  disabled={killActive}
                                >
                                  <X className="h-3.5 w-3.5 mr-2" /> Close 100%
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                          {/* Hidden hotkey anchor: close-selected */}
                          {isSel && (
                            <button
                              data-hotkey="close-selected"
                              className="sr-only"
                              onClick={(e) => { e.stopPropagation(); close(p.ticket); }}
                              aria-label="Close selected"
                            />
                          )}
                        </TableCell>
                      </TableRow>
                      {isEditing && (
                        <TableRow key={`${p.ticket}-edit`} className="bg-muted/40">
                          <TableCell colSpan={11}>
                            <div className="flex items-end gap-2 flex-wrap">
                              <div className="space-y-1">
                                <label className="dm-text-sm text-muted-foreground">SL</label>
                                <Input
                                  type="number"
                                  step="0.00001"
                                  value={editSl}
                                  onChange={(e) => setEditSl(e.target.value)}
                                  className="h-8 w-32 font-mono dm-text-sm"
                                  placeholder={String(p.sl || "")}
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="dm-text-sm text-muted-foreground">TP</label>
                                <Input
                                  type="number"
                                  step="0.00001"
                                  value={editTp}
                                  onChange={(e) => setEditTp(e.target.value)}
                                  className="h-8 w-32 font-mono dm-text-sm"
                                  placeholder={String(p.tp || "")}
                                />
                              </div>
                              <Button size="sm" onClick={() => saveEdit(p.ticket)}>
                                <Save className="h-3.5 w-3.5 mr-1" /> Save
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => setEditTicket(null)}>
                                <ChevronDown className="h-3.5 w-3.5 mr-1" /> Cancel
                              </Button>
                              <span className="dm-text-sm text-muted-foreground ml-2">
                                Modifying #{p.ticket} ({p.symbol})
                              </span>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
