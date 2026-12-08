"use client";

import { useQuery } from "@tanstack/react-query";
import { Trophy, Bot, Cpu, Layers } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import type { AiPerformanceRow } from "@/types";

interface PerfData {
  rows: AiPerformanceRow[];
  bestThisWeek?: { provider: string; model: string; winRate: number } | null;
}

export function AiPerformance() {
  const q = useQuery<PerfData>({
    queryKey: ["ai-performance"],
    queryFn: async () => {
      try {
        const r = await fetch("/api/ai/performance");
        if (!r.ok) return { rows: [] };
        return (await r.json()) as PerfData;
      } catch {
        return { rows: [] };
      }
    },
    refetchInterval: 60000,
  });

  const rows = q.data?.rows ?? [];
  const best = q.data?.bestThisWeek;

  const sorted = [...rows].sort((a, b) => b.total - a.total);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Trophy className="h-4 w-4 text-primary" /> AI Model Leaderboard
          </CardTitle>
          {best && (
            <Badge variant="outline" className="border-success/40 text-success bg-success/10">
              <Trophy className="h-3 w-3 mr-1" /> Best this week: {best.model} ({(best.winRate * 100).toFixed(0)}%)
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <p className="dm-text-sm text-muted-foreground py-4 text-center">
            No AI performance data yet. Run some signals to populate the leaderboard.
          </p>
        ) : (
          <div className="overflow-x-auto scroll-finx max-h-80">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Strategy</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Wins</TableHead>
                  <TableHead className="text-right">Losses</TableHead>
                  <TableHead className="text-right">Win %</TableHead>
                  <TableHead className="text-right">Avg Conf</TableHead>
                  <TableHead className="text-right">Calib Err</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((r, i) => (
                  <TableRow key={`${r.provider}-${r.model}-${r.strategy ?? ""}-${i}`}>
                    <TableCell>
                      <Badge variant="outline" className="text-muted-foreground">
                        {r.provider === "groq" ? <><Bot className="h-3 w-3 mr-1" />Groq</> :
                         r.provider === "ollama" ? <><Cpu className="h-3 w-3 mr-1" />Ollama</> :
                         <><Layers className="h-3 w-3 mr-1" />Ens.</>}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono dm-text-sm">{r.model}</TableCell>
                    <TableCell className="dm-text-sm text-muted-foreground">{r.strategy ?? "—"}</TableCell>
                    <TableCell className="text-right font-mono">{r.total}</TableCell>
                    <TableCell className="text-right font-mono text-success">{r.wins}</TableCell>
                    <TableCell className="text-right font-mono text-destructive">{r.losses}</TableCell>
                    <TableCell className={cn("text-right font-mono font-medium", r.winRate >= 0.55 ? "text-success" : r.winRate < 0.4 ? "text-destructive" : "")}>
                      {(r.winRate * 100).toFixed(0)}%
                    </TableCell>
                    <TableCell className="text-right font-mono dm-text-sm">{r.avgConfidence.toFixed(0)}%</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">
                      {r.calibrationError != null ? r.calibrationError.toFixed(2) : "—"}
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
