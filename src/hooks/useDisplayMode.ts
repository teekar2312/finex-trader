"use client";

import { useEffect } from "react";
import { useAppStore } from "@/lib/store";

/** Applies the data-display attribute to <html> whenever display mode changes. */
export function useDisplayMode() {
  const displayMode = useAppStore((s) => s.displayMode);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-display", displayMode);
    }
  }, [displayMode]);

  // also apply once on mount from persisted value
  useEffect(() => {
    document.documentElement.setAttribute("data-display", displayMode);
    // ensure light theme is the default (force light per FINEX spec)
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "light";
  }, [displayMode]);

  return { displayMode, setDisplayMode };
}
