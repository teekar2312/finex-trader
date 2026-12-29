"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, Moon, Sun, Wifi, WifiOff, RefreshCw, Keyboard, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/hooks/useSession";
import { useMt5Status } from "@/hooks/useMt5Status";
import { isVoiceEnabled, setVoiceEnabled } from "@/hooks/useVoiceAlerts";
import { useAppStore } from "@/lib/store";
import type { DisplayMode, TradingMode } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { KillSwitchPill } from "@/components/trading/KillSwitch";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";

interface AccountData {
  account: {
    equity: number;
    balance: number;
    currency: string;
    leverage: number;
    login: number;
    server: string;
  } | null;
  reachable: boolean;
}

export function Topbar() {
  const { data: session } = useSession();
  const { data: mt5, refetch: refetchMt5 } = useMt5Status();
  const tradingMode = useAppStore((s) => s.tradingMode);
  const setTradingMode = useAppStore((s) => s.setTradingMode);
  const displayMode = useAppStore((s) => s.displayMode);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);
  const setHotkeysOpen = useAppStore((s) => s.setHotkeysOpen);
  const [voiceOn, setVoiceOn] = useState(false);

  // Sync once from localStorage (client-only value).
  useEffect(() => setVoiceOn(isVoiceEnabled()), []);

  const accountQ = useQuery<AccountData>({
    queryKey: ["mt5-account"],
    queryFn: async () => {
      const res = await fetch("/api/mt5/account");
      return (await res.json()) as AccountData;
    },
    refetchInterval: 20000,
  });

  const equity = accountQ.data?.account?.equity ?? null;
  const currency = accountQ.data?.account?.currency ?? "USD";

  const activeNames = session?.activeSessions.map((s) => s.name).join(", ") || "Closed";
  const tradingAllowed = session?.tradingAllowed ?? false;

  const launchMt5 = async () => {
    const t = toast.loading("Launching MT5 via bridge...");
    try {
      const res = await fetch("/api/mt5/launch", { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        toast.success("MT5 launched" + (data.connected ? " & connected" : ""), { id: t });
      } else {
        toast.error(data.error || "Launch failed", { id: t });
      }
      refetchMt5();
    } catch {
      toast.error("Bridge unreachable", { id: t });
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="flex items-center gap-3 px-3 md:px-5 py-2">
        <div className="flex items-center gap-2 md:hidden">
          <Activity className="h-5 w-5 text-primary" />
          <span className="font-bold">FINEX</span>
        </div>

        {/* Session badge */}
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 border",
            tradingAllowed
              ? "border-success/40 bg-success/10 text-success"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          )}
        >
          <span className={cn("h-2 w-2 rounded-full", tradingAllowed ? "bg-success finx-live" : "bg-destructive")} />
          <span className="hidden sm:inline">Sesi:</span>
          <span className="font-medium">{tradingAllowed ? activeNames : "Closed"}</span>
        </Badge>

        <div className="hidden lg:flex items-center gap-1 dm-text-sm text-muted-foreground">
          <span>Jakarta:</span>
          <span className="font-mono text-foreground">
            {session?.nowJakarta
              ? new Date(session.nowJakarta).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Jakarta" })
              : "—"}
          </span>
        </div>

        {/* MT5 status */}
        <button
          onClick={launchMt5}
          className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 dm-text-sm hover:bg-muted transition-colors"
          title={mt5?.connected ? "Connected" : mt5?.reachable ? "Bridge up, MT5 not connected" : "Bridge unreachable - click to launch"}
        >
          {mt5?.connected ? (
            <Wifi className="h-4 w-4 text-success" />
          ) : mt5?.reachable ? (
            <WifiOff className="h-4 w-4 text-warning" />
          ) : (
            <RefreshCw className="h-4 w-4 text-destructive" />
          )}
          <span className="hidden sm:inline">{mt5?.connected ? "MT5 Live" : "MT5 Off"}</span>
        </button>

        <KillSwitchPill />

        {/* Equity */}
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden md:flex flex-col items-end leading-tight">
            <span className="dm-text-sm text-muted-foreground">Equity</span>
            <span className="font-mono font-semibold dm-text-lg">
              {equity !== null ? equity.toLocaleString("en-US", { style: "currency", currency: currency, maximumFractionDigits: 2 }) : "—"}
            </span>
          </div>

          {/* Trading mode switch */}
          <Select value={tradingMode} onValueChange={(v) => setTradingMode(v as TradingMode)}>
            <SelectTrigger className="w-[120px] h-8 dm-text-sm" aria-label="Trading mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manual">Manual</SelectItem>
              <SelectItem value="semi-auto">Semi-Auto</SelectItem>
              <SelectItem value="full-auto">Full-Auto</SelectItem>
            </SelectContent>
          </Select>

          {/* Display mode switch */}
          <Select value={displayMode} onValueChange={(v) => setDisplayMode(v as DisplayMode)}>
            <SelectTrigger className="w-[110px] h-8 dm-text-sm" aria-label="Display mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="compact">Compact</SelectItem>
              <SelectItem value="dense">Dense</SelectItem>
              <SelectItem value="minimal">Minimal</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={voiceOn ? "Voice alerts ON — click to mute" : "Voice alerts OFF — click to enable (order fill, SL/TP, kill switch)"}
            onClick={() => {
              const next = !voiceOn;
              setVoiceEnabled(next);
              setVoiceOn(next);
            }}
          >
            {voiceOn ? <Volume2 className="h-4 w-4 text-success" /> : <VolumeX className="h-4 w-4 text-muted-foreground" />}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Show keyboard shortcuts (?)"
            onClick={() => setHotkeysOpen(true)}
          >
            <Keyboard className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Light theme (locked)"
            disabled
          >
            <Sun className="h-4 w-4 text-warning" />
            <Moon className="hidden" />
          </Button>
        </div>
      </div>
    </header>
  );
}
