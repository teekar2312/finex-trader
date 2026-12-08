"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useState, useEffect } from "react";
import { Toaster as SonnerToaster } from "sonner";
import { useAppStore } from "@/lib/store";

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
