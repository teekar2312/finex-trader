"use client";

import { useEffect } from "react";
import { useAppStore } from "@/lib/store";
import type { DisplayMode, TradingMode } from "@/types";

const PAIRS = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"];

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * Global hotkeys.
 *  b            → focus OrderForm BUY button
 *  s            → focus OrderForm SELL button
 *  x            → close currently selected position (calls /api/mt5/close)
 *  Shift+X      → close all positions (with confirmation)
 *  1..4         → switch symbol (XAU, EUR, GBP, JPY)
 *  m            → cycle trading mode (manual → semi-auto → full-auto)
 *  d            → cycle display mode (compact → dense → minimal)
 *  ?            → toggle hotkeys help overlay
 *  Esc          → close any open dialog
 */
export function useHotkeys(): void {
  const setSymbol = useAppStore((s) => s.setSymbol);
  const setView = useAppStore((s) => s.setView);
  const setTradingMode = useAppStore((s) => s.setTradingMode);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);
  const setHotkeysOpen = useAppStore((s) => s.setHotkeysOpen);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc always works (even in inputs) — closes any open dialog/overlay.
      if (e.key === "Escape") {
        // Radix dialogs close themselves on Esc; just also collapse our overlays.
        setHotkeysOpen(false);
        return;
      }
      if (isEditable(e.target)) return;
      // Ignore modifier combos other than the explicit Shift+X below.
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // ? (Shift+/) → help overlay
      if (e.key === "?") {
        e.preventDefault();
        setHotkeysOpen(true);
        return;
      }

      // Shift+X → close all (with confirmation)
      if (e.shiftKey && (e.key === "X" || e.key === "x")) {
        e.preventDefault();
        const btn = document.querySelector<HTMLButtonElement>("[data-hotkey='close-all']");
        btn?.click();
        return;
      }

      switch (e.key.toLowerCase()) {
        case "b": {
          e.preventDefault();
          const btn = document.querySelector<HTMLButtonElement>("[data-hotkey='order-buy']");
          btn?.focus();
          btn?.click();
          break;
        }
        case "s": {
          e.preventDefault();
          const btn = document.querySelector<HTMLButtonElement>("[data-hotkey='order-sell']");
          btn?.focus();
          btn?.click();
          break;
        }
        case "x": {
          e.preventDefault();
          const btn = document.querySelector<HTMLButtonElement>("[data-hotkey='close-selected']");
          btn?.click();
          break;
        }
        case "1":
        case "2":
        case "3":
        case "4": {
          const idx = Number(e.key) - 1;
          const sym = PAIRS[idx];
          if (sym) {
            e.preventDefault();
            setSymbol(sym);
          }
          break;
        }
        case "m": {
          e.preventDefault();
          const cur = useAppStore.getState().tradingMode;
          const next: TradingMode =
            cur === "manual" ? "semi-auto" : cur === "semi-auto" ? "full-auto" : "manual";
          setTradingMode(next);
          break;
        }
        case "d": {
          e.preventDefault();
          const cur = useAppStore.getState().displayMode;
          const next: DisplayMode =
            cur === "compact" ? "dense" : cur === "dense" ? "minimal" : "compact";
          setDisplayMode(next);
          break;
        }
        default:
          // no-op
          break;
      }
      // view is unused for hotkeys directly (setView ref kept for future)
      void setView;
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSymbol, setView, setTradingMode, setDisplayMode, setHotkeysOpen]);
}
