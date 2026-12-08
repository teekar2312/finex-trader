"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, Save, CheckCircle2, GitMerge } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

type SessionId = "sydney" | "tokyo" | "london" | "newyork";
type OverlapId = "sydney-tokyo" | "london-newyork";

const SESSION_DEFS: { id: SessionId; name: string; region: string; hours: string; color: string }[] = [
  { id: "sydney", name: "Sydney", region: "Pasific", hours: "22:00-07:00 UTC", color: "#0891b2" },
  { id: "tokyo", name: "Tokyo", region: "Asia", hours: "00:00-09:00 UTC", color: "#7c3aed" },
  { id: "london", name: "London", region: "Europe", hours: "08:00-17:00 UTC", color: "#16a34a" },
  { id: "newyork", name: "New York", region: "America", hours: "13:00-22:00 UTC", color: "#d97706" },
];

const OVERLAP_DEFS: { id: OverlapId; name: string; hours: string; color: string; description: string }[] = [
  { id: "sydney-tokyo", name: "Overlap Sydney-Tokyo", hours: "00:00-07:00 UTC", color: "#0ea5e9", description: "Pasific + Asia overlap" },
  { id: "london-newyork", name: "Overlap London-New York", hours: "13:00-17:00 UTC", color: "#db2777", description: "Europe + America overlap (likuiditas tertinggi)" },
];

interface CurrentSession {
  activeSessions: string[];
  activeEnabledSessions: string[];
  enabledSessions: SessionId[];
  activeOverlaps?: string[];
  activeEnabledOverlaps?: string[];
  enabledOverlaps?: OverlapId[];
  tradingAllowed: boolean;
  isWeekend: boolean;
}

export function SessionForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [autoClose, setAutoClose] = useState(true);
  const [weekendBlock, setWeekendBlock] = useState(true);
  const [enabled, setEnabled] = useState<SessionId[]>(["sydney", "tokyo", "london", "newyork"]);
  const [enabledOv, setEnabledOv] = useState<OverlapId[]>(["sydney-tokyo", "london-newyork"]);
  const [synced, setSynced] = useState(false);

  if (settings && !synced) {
    setAutoClose(settings.session.autoCloseAtSessionEnd);
    setWeekendBlock(settings.session.weekendBlock);
    setEnabled(
      settings.session.enabledSessions?.length
        ? settings.session.enabledSessions
        : ["sydney", "tokyo", "london", "newyork"]
    );
    setEnabledOv(
      settings.session.enabledOverlaps?.length
        ? settings.session.enabledOverlaps
        : ["sydney-tokyo", "london-newyork"]
    );
    setSynced(true);
  }

  // Live session state — to show "currently open" indicator next to each toggle.
  const { data: current } = useQuery<CurrentSession>({
    queryKey: ["session-current"],
    queryFn: async () => (await fetch("/api/session/current")).json() as Promise<CurrentSession>,
    refetchInterval: 30000,
  });

  const toggleSession = (id: SessionId) => {
    setEnabled((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const toggleOverlap = (id: OverlapId) => {
    setEnabledOv((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const submit = async () => {
    if (enabled.length === 0 && enabledOv.length === 0) {
      toast.error("Pilih minimal satu sesi atau overlap trading");
      return;
    }
    setBusy(true);
    try {
      const res = await save({
        session: {
          autoCloseAtSessionEnd: autoClose,
          weekendBlock,
          enabledSessions: enabled,
          enabledOverlaps: enabledOv,
        },
      });
      if (res.ok) {
        const total = enabled.length + enabledOv.length;
        toast.success(`Pengaturan sesi disimpan (${enabled.length} sesi + ${enabledOv.length} overlap = ${total} aktif)`);
      } else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg">Trading Sessions (UTC)</CardTitle>
        <CardDescription>
          Pilih sesi dan/atau overlap yang akan diizinkan untuk trading. Sistem menerima order
          saat minimal salah satu sesi/overlap yang dipilih sedang dalam jendela waktunya (UTC).
          Overlap = jendela saat dua sesi buka bersamaan (likuiditas tertinggi). Tampilan jam
          mengikuti Asia/Jakarta GMT+7.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Per-session toggles */}
        <div className="space-y-2">
          <Label className="dm-text-base">Sesi yang Diizinkan</Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SESSION_DEFS.map((s) => {
              const isOn = enabled.includes(s.id);
              const marketOpen = current?.activeSessions?.includes(s.id) ?? false;
              const tradableNow = current?.activeEnabledSessions?.includes(s.id) ?? false;
              return (
                <div
                  key={s.id}
                  className={cn(
                    "rounded-md border p-3 transition-colors",
                    isOn ? "border-border bg-card" : "border-dashed border-border/60 bg-muted/40 opacity-70"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: s.color, opacity: isOn ? 1 : 0.4 }}
                        />
                        <span className="dm-text-sm font-medium truncate">{s.name} ({s.region})</span>
                      </div>
                      <div className="dm-text-sm text-muted-foreground font-mono">{s.hours}</div>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {marketOpen && (
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] h-5",
                              tradableNow
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-muted-foreground/30 bg-muted text-muted-foreground"
                            )}
                          >
                            {tradableNow ? (
                              <><CheckCircle2 className="h-2.5 w-2.5 mr-0.5" /> open & enabled</>
                            ) : (
                              "open in market"
                            )}
                          </Badge>
                        )}
                        {!isOn && (
                          <Badge variant="outline" className="text-[10px] h-5 border-destructive/30 text-destructive">
                            disabled
                          </Badge>
                        )}
                      </div>
                    </div>
                    <Switch checked={isOn} onCheckedChange={() => toggleSession(s.id)} aria-label={`Toggle ${s.name}`} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="dm-text-sm text-muted-foreground">
            {enabled.length === 4
              ? "Semua 4 sesi aktif (default)."
              : `${enabled.length} dari 4 sesi aktif.`}
          </p>
        </div>

        {/* Per-overlap toggles */}
        <div className="space-y-2">
          <Label className="dm-text-base flex items-center gap-1.5">
            <GitMerge className="h-4 w-4 text-primary" />
            Overlap yang Diizinkan
          </Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {OVERLAP_DEFS.map((o) => {
              const isOn = enabledOv.includes(o.id);
              const marketOpen = current?.activeOverlaps?.includes(o.id) ?? false;
              const tradableNow = current?.activeEnabledOverlaps?.includes(o.id) ?? false;
              return (
                <div
                  key={o.id}
                  className={cn(
                    "rounded-md border p-3 transition-colors",
                    isOn ? "border-primary/40 bg-primary/5" : "border-dashed border-border/60 bg-muted/40 opacity-70"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: o.color, opacity: isOn ? 1 : 0.4 }}
                        />
                        <span className="dm-text-sm font-medium truncate">{o.name}</span>
                      </div>
                      <div className="dm-text-sm text-muted-foreground font-mono">{o.hours}</div>
                      <div className="dm-text-sm text-muted-foreground">{o.description}</div>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {marketOpen && (
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] h-5",
                              tradableNow
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-muted-foreground/30 bg-muted text-muted-foreground"
                            )}
                          >
                            {tradableNow ? (
                              <><CheckCircle2 className="h-2.5 w-2.5 mr-0.5" /> open & enabled</>
                            ) : (
                              "open in market"
                            )}
                          </Badge>
                        )}
                        {!isOn && (
                          <Badge variant="outline" className="text-[10px] h-5 border-destructive/30 text-destructive">
                            disabled
                          </Badge>
                        )}
                      </div>
                    </div>
                    <Switch checked={isOn} onCheckedChange={() => toggleOverlap(o.id)} aria-label={`Toggle ${o.name}`} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="dm-text-sm text-muted-foreground">
            Aktifkan overlap untuk membatasi trading hanya saat dua sesi bersamaan buka. Contoh:
            aktifkan hanya <span className="font-medium text-foreground">Overlap London-New York</span> untuk
            trading eksklusif di jendela 13:00-17:00 UTC (likuiditas tertinggi).
          </p>
        </div>

        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div>
            <Label className="dm-text-base">Auto-close semua posisi saat sesi berakhir</Label>
            <p className="dm-text-sm text-muted-foreground">
              Saat tidak ada lagi sesi/overlap yang diaktifkan dalam jendela waktunya (atau weekend),
              tutup semua posisi terbuka.
            </p>
          </div>
          <Switch checked={autoClose} onCheckedChange={setAutoClose} />
        </div>

        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div>
            <Label className="dm-text-base">Blokir trading di akhir pekan (Sabtu/Minggu UTC)</Label>
            <p className="dm-text-sm text-muted-foreground">
              Tidak ada order baru di akhir pekan meskipun ada sesi yang nominalnya buka.
            </p>
          </div>
          <Switch checked={weekendBlock} onCheckedChange={setWeekendBlock} />
        </div>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Session Settings
        </Button>
      </CardContent>
    </Card>
  );
}
