"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useState, useEffect } from "react";
import { Toaster as SonnerToaster } from "sonner";
import { useAppStore } from "@/lib/store";
import { useHotkeys } from "@/hooks/useHotkeys";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: 1 },
        },
      })
  );
  const displayMode = useAppStore((s) => s.displayMode);

  // apply display mode + force light theme on the document
  useEffect(() => {
    const el = document.documentElement;
    el.setAttribute("data-display", displayMode);
    el.classList.remove("dark");
    el.style.colorScheme = "light";
  }, [displayMode]);

  // Graceful shutdown — warn user before leaving/closing tab if there are open positions.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      // Cheap synchronous check: read cached open-positions from sessionStorage cache
      // populated by the PositionTable component. If present and non-empty, warn.
      try {
        const cached = sessionStorage.getItem("open-positions-count");
        if (cached && Number(cached) > 0) {
          e.preventDefault();
          // Browsers ignore custom text but require returnValue to be set.
          e.returnValue = "You have open positions on a REAL account. Are you sure you want to leave?";
          return e.returnValue;
        }
      } catch {
        // sessionStorage may be unavailable; skip the check.
      }
      return undefined;
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // Global hotkeys (? for help, b/s/x/m/d, etc.)
  useHotkeys();

  return (
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" enableSystem={false}>
        {children}
        <SonnerToaster
          position="top-right"
          richColors
          closeButton
          toastOptions={{
            style: { fontSize: "var(--dm-font-base)" },
          }}
        />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
