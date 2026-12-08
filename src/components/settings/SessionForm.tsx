"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Loader2, Save } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";

export function SessionForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [autoClose, setAutoClose] = useState(settings?.session.autoCloseAtSessionEnd ?? true);
  const [weekendBlock, setWeekendBlock] = useState(settings?.session.weekendBlock ?? true);

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setAutoClose(settings.session.autoCloseAtSessionEnd);
    setWeekendBlock(settings.session.weekendBlock);
    setSynced(true);
  }

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save({ session: { autoCloseAtSessionEnd: autoClose, weekendBlock } });
      if (res.ok) toast.success("Session settings saved");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg">Trading Sessions (UTC)</CardTitle>
        <CardDescription>
          Sessions (server UTC, displayed in Asia/Jakarta GMT+7): Sydney 22-07, Tokyo 00-09, London 08-17, New York 13-22.
          Overlaps: Sydney-Tokyo 00-07, London-New York 13-17.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { n: "Sydney (Pasific)", h: "22:00-07:00 UTC", c: "#0891b2" },
            { n: "Tokyo (Asia)", h: "00:00-09:00 UTC", c: "#7c3aed" },
            { n: "London (Europe)", h: "08:00-17:00 UTC", c: "#16a34a" },
            { n: "New York (America)", h: "13:00-22:00 UTC", c: "#d97706" },
          ].map((s) => (
            <div key={s.n} className="rounded-md border border-border p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.c }} />
                <span className="dm-text-sm font-medium">{s.n}</span>
              </div>
              <div className="dm-text-sm text-muted-foreground font-mono">{s.h}</div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div>
            <Label className="dm-text-base">Auto-close all positions at session end</Label>
            <p className="dm-text-sm text-muted-foreground">When the active session window closes (or weekend), flatten all open positions automatically.</p>
          </div>
          <Switch checked={autoClose} onCheckedChange={setAutoClose} />
        </div>

        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div>
            <Label className="dm-text-base">Block trading on weekends (Sat/Sun UTC)</Label>
            <p className="dm-text-sm text-muted-foreground">No new orders on weekends even if a session window nominally overlaps.</p>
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
