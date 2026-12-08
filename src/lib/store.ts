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
  | "logs";

interface AppState {
  displayMode: DisplayMode;
  tradingMode: TradingMode;
  view: ViewId;
  symbol: string;
  setDisplayMode: (m: DisplayMode) => void;
  setTradingMode: (m: TradingMode) => void;
  setView: (v: ViewId) => void;
  setSymbol: (s: string) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      displayMode: "compact",
      tradingMode: "manual",
      view: "dashboard",
      symbol: "XAUUSD",
      setDisplayMode: (m) => set({ displayMode: m }),
      setTradingMode: (m) => set({ tradingMode: m }),
      setView: (v) => set({ view: v }),
      setSymbol: (s) => set({ symbol: s }),
    }),
    { name: "finex-store" }
  )
);
