"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DisplayMode, TradingMode } from "@/types";

export type ViewId =
  | "dashboard"
  | "chart"
  | "positions"
  | "signals"
  | "news"
  | "settings"
  | "logs"
  | "performance"
  | "backtest"
  | "alerts";

interface AppState {
  displayMode: DisplayMode;
  tradingMode: TradingMode;
  view: ViewId;
  symbol: string;
  /** Currently selected position ticket (for hotkeys `x` close-selected + journal). */
  selectedTicket: number | null;
  /** Hotkeys help overlay visibility (toggled with `?`). */
  hotkeysOpen: boolean;
  setDisplayMode: (m: DisplayMode) => void;
  setTradingMode: (m: TradingMode) => void;
  setView: (v: ViewId) => void;
  setSymbol: (s: string) => void;
  setSelectedTicket: (t: number | null) => void;
  setHotkeysOpen: (open: boolean) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      displayMode: "compact",
      tradingMode: "manual",
      view: "dashboard",
      symbol: "XAUUSD",
      selectedTicket: null,
      hotkeysOpen: false,
      setDisplayMode: (m) => set({ displayMode: m }),
      setTradingMode: (m) => set({ tradingMode: m }),
      setView: (v) => set({ view: v }),
      setSymbol: (s) => set({ symbol: s }),
      setSelectedTicket: (t) => set({ selectedTicket: t }),
      setHotkeysOpen: (open) => set({ hotkeysOpen: open }),
    }),
    { name: "finex-store" }
  )
);
