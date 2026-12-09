"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Newspaper, Calendar, AlertCircle, Timer } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

const IMPACTS = ["all", "high", "medium", "low"] as const;
const COUNTRIES = ["all", "USD", "EUR", "GBP", "JPY"] as const;

export function NewsCalendar({ limit = 30 }: { limit?: number }) {
  const [impact, setImpact] = useState<(typeof IMPACTS)[number]>("all");
  const [country, setCountry] = useState<(typeof COUNTRIES)[number]>("all");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  const q = useQuery<CalData>({
    queryKey: ["news-calendar"],
    queryFn: async () => (await fetch("/api/news/calendar")).json(),
    refetchInterval: 60000,
  });

  // Filter + sort ascending by time (soonest first)
  const events = useMemo(() => {
    const list = (q.data?.events ?? [])
      .filter((e) => impact === "all" || e.impact === impact)
      .filter((e) => country === "all" || e.country.toUpperCase().includes(country))
      .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
    return list.slice(0, limit);
  }, [q.data?.events, impact, country, limit]);

  // Next high-impact event (within next 24h)
  const nextHigh = useMemo(() => {
    const future = (q.data?.events ?? [])
      .filter((e) => e.impact === "high")
      .filter((e) => new Date(e.time).getTime() > now)
      .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
    return future[0] ?? null;
  }, [q.data?.events, now]);

  const countdown = useMemo(() => formatCountdown(nextHigh ? new Date(nextHigh.time).getTime() - now : 0), [nextHigh, now]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-primary" />
            News & Calendar
          </CardTitle>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex gap-0.5">
              {IMPACTS.map((i) => (
                <Button
                  key={i}
                  size="sm"
                  variant={impact === i ? "default" : "outline"}
                  className="h-7 px-2 dm-text-sm capitalize"
                  onClick={() => setImpact(i)}
                >
                  {i}
                </Button>
              ))}
            </div>
            <div className="flex gap-0.5">
              {COUNTRIES.map((c) => (
                <Button
                  key={c}
                  size="sm"
                  variant={country === c ? "default" : "outline"}
                  className="h-7 px-2 dm-text-sm"
                  onClick={() => setCountry(c)}
                >
                  {c}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!q.data?.hasToken && (
          <div className="flex items-start gap-2 rounded-md bg-warning/10 border border-warning/30 px-3 py-2 dm-text-sm text-warning">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>No Tiingo token configured. Add it in Settings to fetch live economic news & calendar.</span>
          </div>
        )}

        {/* Next high-impact countdown */}
        {nextHigh && (
          <div className={cn(
            "rounded-md border px-3 py-2 flex items-center gap-2 dm-text-sm",
            isWithin(nextHigh.time, 15 * 60 * 1000, now)
              ? "border-destructive/50 bg-destructive/10 text-destructive animate-pulse"
              : isWithin(nextHigh.time, 60 * 60 * 1000, now)
              ? "border-warning/50 bg-warning/10 text-warning"
              : "border-border bg-muted/30"
          )}>
            <Timer className="h-4 w-4 shrink-0" />
            <span className="font-medium">Next high-impact:</span>
            <span className="flex-1 truncate">{nextHigh.event} ({nextHigh.country})</span>
            <span className="font-mono font-semibold">{countdown}</span>
          </div>
        )}

        {q.isLoading ? (
          <p className="dm-text-sm text-muted-foreground py-6 text-center">Loading events...</p>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <Newspaper className="h-8 w-8 mb-2 opacity-50" />
            <span className="dm-text-sm">{q.data?.error ? "No events available" : "No events match filter"}</span>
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
                {events.map((e, i) => {
                  const ms = new Date(e.time).getTime() - now;
                  const imminent = ms > 0 && ms < 15 * 60 * 1000;
                  const soon = ms > 0 && ms < 60 * 60 * 1000;
                  return (
                    <TableRow
                      key={e.externalId ?? i}
                      className={cn(
                        imminent && e.impact === "high" && "bg-destructive/5",
                        soon && e.impact === "high" && !imminent && "bg-warning/5"
                      )}
                    >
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

function formatCountdown(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}j ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function isWithin(timeStr: string | Date, ms: number, now: number): boolean {
  const t = new Date(timeStr).getTime();
  return t > now && t - now < ms;
}
