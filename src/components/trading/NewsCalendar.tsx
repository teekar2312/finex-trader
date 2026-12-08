"use client";

import { useQuery } from "@tanstack/react-query";
import { Newspaper, Calendar, AlertCircle } from "lucide-react";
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
import type { NewsEvent } from "@/types";

interface CalData {
  events: NewsEvent[];
  source: string;
  error?: string;
  hasToken: boolean;
}

export function NewsCalendar({ limit = 30 }: { limit?: number }) {
  const q = useQuery<CalData>({
    queryKey: ["news-calendar"],
    queryFn: async () => (await fetch("/api/news/calendar")).json(),
    refetchInterval: 60000,
  });

  const events = (q.data?.events ?? []).slice(0, limit);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-primary" />
            News & Calendar
          </CardTitle>
          <Badge variant="outline" className="text-muted-foreground">
            <Calendar className="h-3 w-3 mr-1" /> Tiingo
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {!q.data?.hasToken && (
          <div className="flex items-start gap-2 rounded-md bg-warning/10 border border-warning/30 px-3 py-2 dm-text-sm text-warning mb-3">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>No Tiingo token configured. Add it in Settings to fetch live economic news & calendar.</span>
          </div>
        )}
        {q.isLoading ? (
          <p className="dm-text-sm text-muted-foreground py-6 text-center">Loading events...</p>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <Newspaper className="h-8 w-8 mb-2 opacity-50" />
            <span className="dm-text-sm">{q.data?.error ? "No events available" : "No events today"}</span>
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto scroll-finx">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Impact</TableHead>
                  <TableHead className="text-right">Prev</TableHead>
                  <TableHead className="text-right">Fcst</TableHead>
                  <TableHead className="text-right">Actual</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((e, i) => (
                  <TableRow key={e.externalId ?? i}>
                    <TableCell className="font-mono dm-text-sm whitespace-nowrap">
                      {new Date(e.time).toLocaleString("id-ID", { day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })}
                    </TableCell>
                    <TableCell className="dm-text-sm">
                      <div className="font-medium leading-tight">{e.event}</div>
                      <div className="text-muted-foreground text-[11px]">{e.country}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn(
                        "dm-text-sm",
                        e.impact === "high" ? "border-destructive/40 text-destructive" :
                        e.impact === "medium" ? "border-warning/40 text-warning" :
                        "border-border text-muted-foreground"
                      )}>
                        {e.impact}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono dm-text-sm text-muted-foreground">{e.previous ?? "—"}</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm">{e.forecast ?? "—"}</TableCell>
                    <TableCell className="text-right font-mono dm-text-sm font-medium">{e.actual ?? "—"}</TableCell>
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
