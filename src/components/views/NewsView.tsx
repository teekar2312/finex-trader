"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NewsCalendar } from "@/components/trading/NewsCalendar";
import { PriceAlerts } from "@/components/trading/PriceAlerts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { NewsEvent } from "@/types";

interface HighData {
  events: NewsEvent[];
  source: string;
  error?: string;
  hasToken: boolean;
}

export function NewsView() {
  const [filterHigh, setFilterHigh] = useState(false);
  const q = useQuery<HighData>({
    queryKey: ["news-high"],
    queryFn: async () => (await fetch("/api/news/high-impact")).json(),
    refetchInterval: 60000,
  });
  const high = q.data?.events ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="dm-text-lg">High-Impact USD News (Tiga Angka Emas)</CardTitle>
            <div className="flex items-center gap-2">
              <Label className="dm-text-sm text-muted-foreground">Only USD high-impact</Label>
              <Switch checked={filterHigh} onCheckedChange={setFilterHigh} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {!q.data?.hasToken && (
            <p className="dm-text-sm text-warning mb-3">No Tiingo token configured. Add it in Settings to fetch live news.</p>
          )}
          {high.length === 0 ? (
            <p className="dm-text-sm text-muted-foreground py-6 text-center">No high-impact USD news in the current window.</p>
          ) : (
            <div className="space-y-2">
              {high.map((e, i) => {
                const parse = (s?: string | null) => {
                  if (!s) return null;
                  const m = String(s).replace(/[^0-9.\-]/g, "");
                  const v = Number(m);
                  return Number.isFinite(v) ? v : null;
                };
                const f = parse(e.forecast);
                const a = parse(e.actual);
                const dev = f !== null && a !== null ? a - f : null;
                return (
                  <div key={e.externalId ?? i} className="rounded-md border border-border p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium dm-text-base">{e.event}</span>
                      <Badge variant="outline" className="border-destructive/40 text-destructive">high</Badge>
                    </div>
                    <div className="flex flex-wrap gap-4 dm-text-sm font-mono">
                      <span><span className="text-muted-foreground">Previous:</span> {e.previous ?? "—"}</span>
                      <span><span className="text-muted-foreground">Forecast:</span> {e.forecast ?? "—"}</span>
                      <span><span className="text-muted-foreground">Actual:</span> {e.actual ?? "pending"}</span>
                      {dev !== null && (
                        <span className={cn(dev >= 0 ? "text-success" : "text-destructive")}>
                          dev {dev >= 0 ? "+" : ""}{dev.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <p className="dm-text-sm text-muted-foreground mt-1">
                      {new Date(e.time).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })} (Jakarta)
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
      <NewsCalendar limit={50} />
      <PriceAlerts />
    </div>
  );
}
