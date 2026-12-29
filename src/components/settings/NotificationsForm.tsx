"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Loader2, Save, Send, Bell } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";

const EVENT_OPTIONS = [
  { id: "order_open", label: "Order opened" },
  { id: "order_close", label: "Order closed" },
  { id: "sl_hit", label: "Stop-loss hit" },
  { id: "tp_hit", label: "Take-profit hit" },
  { id: "daily_stop", label: "Daily stop hit" },
  { id: "bridge_disconnect", label: "Bridge disconnected" },
  { id: "news_upcoming", label: "News upcoming (high-impact)" },
  { id: "ai_signal", label: "AI signal generated" },
  { id: "kill_switch", label: "Kill switch toggled" },
];

export function NotificationsForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [commands, setCommands] = useState(false);

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setToken(settings.telegramBotToken ?? "");
    setChatId(settings.telegramChatId ?? "");
    setEvents(settings.telegramEvents ?? EVENT_OPTIONS.map((e) => e.id));
    setCommands(settings.telegramCommandsEnabled ?? false);
    setSynced(true);
  }

  const toggleEvent = (id: string) => {
    setEvents((arr) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]));
  };

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save({ telegramBotToken: token, telegramChatId: chatId, telegramEvents: events, telegramCommandsEnabled: commands });
      if (res.ok) toast.success("Notification settings saved");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!chatId) {
      toast.error("Enter a Chat ID first");
      return;
    }
    setTesting(true);
    const t = toast.loading("Sending test message...");
    try {
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId }),
      });
      const data = await res.json();
      if (data.ok) toast.success("Test message sent", { id: t });
      else toast.error(data.error || "Test failed", { id: t });
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg flex items-center gap-2">
          <Bell className="h-4 w-4 text-primary" /> Notifications (Telegram)
        </CardTitle>
        <CardDescription>Get push notifications for trade events and risk alerts. Bot token is encrypted at rest.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="dm-text-sm">Telegram Bot Token</Label>
            <Input value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456:ABC-DEF..." type="password" className="h-9 font-mono dm-text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="dm-text-sm">Chat ID</Label>
            <Input value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="e.g. 123456789 or -100..." className="h-9 font-mono dm-text-sm" />
          </div>
        </div>

        <div className="space-y-2">
          <Label className="dm-text-base">Events to notify</Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {EVENT_OPTIONS.map((e) => {
              const on = events.includes(e.id);
              return (
                <div
                  key={e.id}
                  className={`flex items-center justify-between rounded-md border p-2 ${on ? "border-border bg-card" : "border-dashed border-border/60 bg-muted/40"}`}
                >
                  <span className="dm-text-sm">{e.label}</span>
                  <Switch checked={on} onCheckedChange={() => toggleEvent(e.id)} aria-label={e.label} />
                </div>
              );
            })}
          </div>
        </div>

        {/* Remote control via Telegram commands */}
        <div className="flex items-start justify-between gap-3 rounded-md border border-border p-3">
          <div className="space-y-0.5">
            <Label className="dm-text-sm">Remote Control (perintah masuk)</Label>
            <p className="dm-text-xs text-muted-foreground leading-snug">
              Aktifkan untuk mengendalikan trading dari HP via bot yang sama: /status, /positions, /close &lt;ticket&gt;, /flatten, /kill.
              Hanya Chat ID di atas yang diizinkan.
            </p>
          </div>
          <Switch checked={commands} onCheckedChange={setCommands} aria-label="Telegram remote control" />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
            Save Notifications
          </Button>
          <Button onClick={test} variant="outline" disabled={testing}>
            {testing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
            Send Test Message
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
