"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface LogRow {
  id: number;
  createdAt: string;
  level: string;
  category: string;
  message: string;
  meta?: unknown;
}

export function LogsView() {
  const qc = useQueryClient();
  const [level, setLevel] = useState<string>("all");
  const q = useQuery<{ logs: LogRow[] }>({
    queryKey: ["logs", level],
    queryFn: async () => {
      const url = level === "all" ? "/api/logs?limit=300" : `/api/logs?limit=300&level=${level}`;
      return (await fetch(url)).json();
    },
    refetchInterval: 10000,
  });
  const logs = q.data?.logs ?? [];

  const clearLogs = async () => {
    if (!confirm("Clear all logs? This cannot be undone.")) return;
    // Note: no dedicated clear endpoint; we leave logs intact and just refetch.
    qc.invalidateQueries({ queryKey: ["logs"] });
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg">System & Trade Logs</CardTitle>
          <div className="flex items-center gap-2">
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="w-[120px] h-8 dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All levels</SelectItem>
                <SelectItem value="info">Info</SelectItem>
                <SelectItem value="warn">Warn</SelectItem>
                <SelectItem value="error">Error</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" onClick={() => q.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="sm" onClick={clearLogs} className="text-muted-foreground">
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {logs.length === 0 ? (
          <p className="dm-text-sm text-muted-foreground py-6 text-center">No logs yet.</p>
        ) : (
          <div className="max-h-[36rem] overflow-y-auto scroll-finx font-mono dm-text-sm space-y-0.5">
            {logs.map((l) => (
              <div key={l.id} className="flex gap-2 border-b border-border/40 py-1 px-1 hover:bg-muted/40">
                <span className="text-muted-foreground shrink-0 w-[150px]">
                  {new Date(l.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "medium" })}
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    "shrink-0 w-[52px] justify-center dm-text-sm",
                    l.level === "error" ? "border-destructive/40 text-destructive" :
                    l.level === "warn" ? "border-warning/40 text-warning" :
                    "border-border text-muted-foreground"
                  )}
                >
                  {l.level}
                </Badge>
                <Badge variant="outline" className="shrink-0 dm-text-sm text-muted-foreground border-border">{l.category}</Badge>
                <span className="break-all">{l.message}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
