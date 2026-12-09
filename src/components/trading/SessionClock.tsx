"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, XCircle, Clock, GitMerge } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface SessionAll {
  sessions: { id: string; name: string; region: string; startUtc: number; endUtc: number; color: string }[];
  overlaps: { id: string; name: string; sessions: string[]; startUtc: number; endUtc: number; color: string }[];
  bands: { id: string; name: string; startUtc: number; endUtc: number; color: string; leftPct: number; widthPct: number; wraps: boolean }[];
  overlapBands: { id: string; name: string; startUtc: number; endUtc: number; color: string; leftPct: number; widthPct: number }[];
  enabledSessions?: string[];
  enabledOverlaps?: string[];
  activeEnabledSessions?: string[];
  activeEnabledOverlaps?: string[];
  nowUtc: string;
  nowJakarta: string;
  utcHour: number;
  isWeekend: boolean;
  activeSessions: string[];
  activeOverlaps?: string[];
  tradingAllowed: boolean;
  blockReason: string | null;
}

export function SessionClock() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(i);
  }, []);

  const { data } = useQuery<SessionAll>({
    queryKey: ["session-all", tick],
    queryFn: async () => {
      const res = await fetch("/api/session/all");
      return (await res.json()) as SessionAll;
    },
    refetchInterval: 30000,
  });

  const utcHour = data?.utcHour ?? new Date().getUTCHours() + new Date().getUTCMinutes() / 60;
  const markerPct = (utcHour / 24) * 100;
  const now = new Date();
  const jakartaTime = now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
  const utcTime = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="dm-text-lg flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            Session Clock
          </CardTitle>
          <Badge
            variant="outline"
            className={cn(
              data?.tradingAllowed
                ? "border-success/40 bg-success/10 text-success"
                : "border-destructive/40 bg-destructive/10 text-destructive"
            )}
          >
            {data?.tradingAllowed ? (
              <><CheckCircle2 className="h-3 w-3 mr-1" /> Trading: ALLOWED</>
            ) : (
              <><XCircle className="h-3 w-3 mr-1" /> BLOCKED</>
            )}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* 24h bar */}
        <div className="relative h-10 rounded-md bg-muted overflow-hidden border border-border">
          {/* session bands — disabled sessions are dimmed + striped */}
          {data?.bands.map((b) => {
            const isEnabled = !data?.enabledSessions || data.enabledSessions.length === 0 || data.enabledSessions.includes(b.id);
            return (
              <div
                key={b.id}
                className="absolute top-0 bottom-0"
                style={{
                  left: `${b.leftPct}%`,
                  width: `${b.widthPct}%`,
                  backgroundColor: b.color,
                  opacity: isEnabled ? 0.45 : 0.12,
                  backgroundImage: isEnabled ? "none" : "repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(255,255,255,0.4) 4px, rgba(255,255,255,0.4) 6px)",
                }}
                title={`${b.name} ${b.startUtc}:00-${b.endUtc}:00 UTC${isEnabled ? "" : " (disabled in Settings)"}`}
              />
            );
          })}
          {data?.bands.filter((b) => b.wraps).map((b) => {
            const isEnabled = !data?.enabledSessions || data.enabledSessions.length === 0 || data.enabledSessions.includes(b.id);
            return (
              <div
                key={b.id + "-wrap"}
                className="absolute top-0 bottom-0"
                style={{
                  left: "0%",
                  width: `${(b.endUtc / 24) * 100}%`,
                  backgroundColor: b.color,
                  opacity: isEnabled ? 0.45 : 0.12,
                  backgroundImage: isEnabled ? "none" : "repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(255,255,255,0.4) 4px, rgba(255,255,255,0.4) 6px)",
                }}
                title={`${b.name} (wrap) ${b.startUtc}:00-${b.endUtc}:00 UTC${isEnabled ? "" : " (disabled)"}`}
              />
            );
          })}
          {/* overlap bands — disabled overlaps are dimmed + striped */}
          {data?.overlapBands.map((o) => {
            const isEnabled = !data?.enabledOverlaps || data.enabledOverlaps.length === 0 || data.enabledOverlaps.includes(o.id);
            return (
              <div
                key={o.id}
                className="absolute top-0 bottom-0 border-x border-white/40"
                style={{
                  left: `${o.leftPct}%`,
                  width: `${o.widthPct}%`,
                  backgroundColor: o.color,
                  opacity: isEnabled ? 0.55 : 0.12,
                  backgroundImage: isEnabled ? "none" : "repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(255,255,255,0.4) 4px, rgba(255,255,255,0.4) 6px)",
                }}
                title={`Overlap ${o.name} ${o.startUtc}:00-${o.endUtc}:00 UTC${isEnabled ? "" : " (disabled in Settings)"}`}
              />
            );
          })}
          {/* hour ticks */}
          {Array.from({ length: 24 }).map((_, h) => (
            <div
              key={h}
              className="absolute top-0 bottom-0 border-l border-border/40"
              style={{ left: `${(h / 24) * 100}%` }}
            />
          ))}
          {/* current time marker */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-destructive"
            style={{ left: `${markerPct}%` }}
            title="Now (UTC)"
          >
            <div className="absolute -top-1 -translate-x-1/2 h-2 w-2 rounded-full bg-destructive" />
          </div>
        </div>

        {/* hour labels */}
        <div className="flex justify-between dm-text-sm text-muted-foreground font-mono">
          <span>00</span><span>06</span><span>12</span><span>18</span><span>24 UTC</span>
        </div>

        {/* session chips — show disabled state */}
        <div className="flex flex-wrap gap-1.5">
          {data?.sessions.map((s) => {
            const marketOpen = data.activeSessions.includes(s.id);
            const enabledNow = data.activeEnabledSessions?.includes(s.id);
            const isEnabled = !data?.enabledSessions || data.enabledSessions.length === 0 || data.enabledSessions.includes(s.id);
            return (
              <Badge
                key={s.id}
                variant="outline"
                className={cn(
                  "gap-1",
                  enabledNow && "ring-1 ring-offset-0",
                  !isEnabled && "line-through opacity-50"
                )}
                style={{ borderColor: s.color, color: enabledNow ? s.color : undefined }}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color, opacity: marketOpen ? 1 : 0.4 }} />
                {s.name}
                <span className="opacity-60">{s.startUtc}-{s.endUtc}</span>
                {!isEnabled && <span className="text-[10px] text-destructive ml-0.5">OFF</span>}
              </Badge>
            );
          })}
        </div>

        {/* overlap chips */}
        {data?.overlaps && data.overlaps.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {data.overlaps.map((o) => {
              const marketOpen = data.activeOverlaps?.includes(o.id) ?? false;
              const enabledNow = data.activeEnabledOverlaps?.includes(o.id) ?? false;
              const isEnabled = !data?.enabledOverlaps || data.enabledOverlaps.length === 0 || data.enabledOverlaps.includes(o.id);
              return (
                <Badge
                  key={o.id}
                  variant="outline"
                  className={cn(
                    "gap-1 border-dashed",
                      enabledNow && "ring-1 ring-offset-0",
                      !isEnabled && "line-through opacity-50"
                  )}
                  style={{ borderColor: o.color, color: enabledNow ? o.color : undefined }}
                >
                  <GitMerge className="h-2.5 w-2.5" style={{ color: o.color }} />
                  Overlap {o.name}
                  <span className="opacity-60">{o.startUtc}-{o.endUtc}</span>
                  {!isEnabled && <span className="text-[10px] text-destructive ml-0.5">OFF</span>}
                </Badge>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between dm-text-sm pt-1 border-t border-border">
          <div className="flex gap-3">
            <span className="text-muted-foreground">UTC:</span>
            <span className="font-mono">{utcTime}</span>
          </div>
          <div className="flex gap-3">
            <span className="text-muted-foreground">Jakarta (GMT+7):</span>
            <span className="font-mono">{jakartaTime}</span>
          </div>
        </div>

        {data && !data.tradingAllowed && (
          <div className="rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2 dm-text-sm text-destructive">
            {data.blockReason}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
