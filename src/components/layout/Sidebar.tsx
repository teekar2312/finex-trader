"use client";

import { LayoutDashboard, CandlestickChart, ListOrdered, Sparkles, Newspaper, Settings as SettingsIcon, ScrollText, TrendingUp, Trophy, FlaskConical, Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore, type ViewId } from "@/lib/store";

const NAV: { id: ViewId; label: string; idLabel: string; icon: React.ElementType }[] = [
  { id: "dashboard", label: "Dashboard", idLabel: "Dasbor", icon: LayoutDashboard },
  { id: "chart", label: "Chart", idLabel: "Grafik", icon: CandlestickChart },
  { id: "positions", label: "Positions", idLabel: "Posisi", icon: ListOrdered },
  { id: "performance", label: "Performance", idLabel: "Performa", icon: Trophy },
  { id: "signals", label: "AI Signals", idLabel: "Sinyal AI", icon: Sparkles },
  { id: "backtest", label: "Backtest", idLabel: "Backtest", icon: FlaskConical },
  { id: "news", label: "News", idLabel: "Berita", icon: Newspaper },
  { id: "alerts", label: "Alerts", idLabel: "Alert", icon: Bell },
  { id: "settings", label: "Settings", idLabel: "Pengaturan", icon: SettingsIcon },
  { id: "logs", label: "Logs", idLabel: "Log", icon: ScrollText },
];

export function Sidebar() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);

  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2 px-4 py-4 border-b border-sidebar-border">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <TrendingUp className="h-5 w-5" />
        </div>
        <div className="leading-tight">
          <div className="dm-text-lg font-bold tracking-tight">FINEX Trader</div>
          <div className="dm-text-sm text-muted-foreground">Indonesia</div>
        </div>
      </div>

      <nav className="flex-1 px-2 py-3 space-y-1 scroll-finx overflow-y-auto">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setView(item.id)}
              className={cn(
                "flex w-full items-center gap-3 rounded-md px-3 py-2 dm-text-base text-left transition-colors",
                active
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              )}
              aria-current={active ? "page" : undefined}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{item.label}</span>
              <span className="dm-text-sm opacity-60">{item.idLabel}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border px-4 py-3 dm-text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-success" />
          <span>REAL ACCOUNT</span>
        </div>
        <div className="mt-1 text-[11px] leading-snug opacity-70">
          Server: Finex-indo. No simulation. Trade only during active sessions.
        </div>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  // On mobile, show the most important 5 to avoid clutter.
  const MOBILE_NAV = NAV.filter((n) => ["dashboard", "chart", "positions", "signals", "settings"].includes(n.id));
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card flex justify-around dm-text-sm">
      {MOBILE_NAV.map((item) => {
        const Icon = item.icon;
        const active = view === item.id;
        return (
          <button
            key={item.id}
            onClick={() => setView(item.id)}
            className={cn(
              "flex flex-col items-center gap-0.5 px-2 py-2 flex-1",
              active ? "text-primary" : "text-muted-foreground"
            )}
          >
            <Icon className="h-4 w-4" />
            <span className="text-[10px]">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
