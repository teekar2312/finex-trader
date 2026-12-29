"use client";

import { useEffect } from "react";
import { Sidebar, MobileNav } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { useAppStore, type ViewId } from "@/lib/store";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useVoiceAlerts } from "@/hooks/useVoiceAlerts";
import { DashboardView } from "@/components/views/DashboardView";
import { ChartView } from "@/components/views/ChartView";
import { PositionsView } from "@/components/views/PositionsView";
import { SignalsView } from "@/components/views/SignalsView";
import { NewsView } from "@/components/views/NewsView";
import { SettingsView } from "@/components/views/SettingsView";
import { LogsView } from "@/components/views/LogsView";
import { PerformanceView } from "@/components/views/PerformanceView";
import { BacktestView } from "@/components/views/BacktestView";
import { AlertsView } from "@/components/views/AlertsView";
import { HotkeysHelp } from "@/components/trading/HotkeysHelp";

export default function Home() {
  const view = useAppStore((s) => s.view);
  const displayMode = useAppStore((s) => s.displayMode);
  const setView = useAppStore((s) => s.setView);
  const ws = useWebSocket();
  // Voice alerts react to the same SSE stream (single connection).
  useVoiceAlerts(ws.lastEvent);

  // ensure display mode attribute is applied on first paint
  useEffect(() => {
    document.documentElement.setAttribute("data-display", displayMode);
  }, [displayMode]);

  // Deep links / PWA shortcuts: /?view=positions jumps straight to a view.
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("view");
    const valid: ViewId[] = [
      "dashboard", "chart", "positions", "signals", "news", "settings",
      "logs", "performance", "backtest", "alerts",
    ];
    if (param && valid.includes(param as ViewId)) {
      setView(param as ViewId);
      window.history.replaceState({}, "", "/");
    }
  }, [setView]);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <div className="flex flex-1 min-h-0">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <Topbar />
          <main className="flex-1 overflow-y-auto scroll-finx p-3 md:p-5 pb-20 md:pb-5" data-view={view}>
            {view === "dashboard" && <DashboardView />}
            {view === "chart" && <ChartView />}
            {view === "positions" && <PositionsView />}
            {view === "performance" && <PerformanceView />}
            {view === "signals" && <SignalsView />}
            {view === "backtest" && <BacktestView />}
            {view === "news" && <NewsView />}
            {view === "alerts" && <AlertsView />}
            {view === "settings" && <SettingsView />}
            {view === "logs" && <LogsView />}
          </main>
        </div>
      </div>

      <footer className="mt-auto border-t border-border bg-card px-4 py-2 dm-text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            FINEX Indonesia Trader - REAL ACCOUNT only. Server: Finex-indo. No simulation.
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className={ws.connected ? "h-2 w-2 rounded-full bg-success finx-live" : "h-2 w-2 rounded-full bg-muted-foreground"} />
              {ws.connected ? "Live" : "Offline"}
            </span>
            <span>UTC server time · Jakarta GMT+7 display</span>
            <span className="hidden sm:inline opacity-60">Press ? for shortcuts</span>
          </span>
        </div>
      </footer>

      <MobileNav />
      <HotkeysHelp />
    </div>
  );
}
