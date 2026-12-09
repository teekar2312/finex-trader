"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useState, useEffect, useRef, useCallback } from "react";
import { Toaster as SonnerToaster, toast } from "sonner";
import { useAppStore } from "@/lib/store";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useSettings } from "@/hooks/useSettings";
import {
  checkSessionTimeout,
  extendSession,
  getLastActivityAt,
  setLastActivityAt,
} from "@/lib/session-timeout";
import { SessionLock } from "@/components/trading/SessionLock";

// Activity events that count as "user is here".
const ACTIVITY_EVENTS: Array<keyof WindowEventMap> = [
  "mousedown",
  "mousemove",
  "keydown",
  "scroll",
  "touchstart",
  "click",
];

// Throttle activity tracking to one extendSession() call every 5s.
const ACTIVITY_THROTTLE_MS = 5000;
// Polling interval for timeout check.
const TIMEOUT_POLL_MS = 10_000;
// Polling interval for bridge watchdog.
const WATCHDOG_POLL_MS = 60_000;

/**
 * Inner providers component that runs INSIDE the QueryClientProvider so it
 * can use react-query hooks (useSettings) for session-timeout config.
 */
function InnerProviders({ children }: { children: React.ReactNode }) {
  const tradingMode = useAppStore((s) => s.tradingMode);
  const setTradingMode = useAppStore((s) => s.setTradingMode);

  // Settings: used for sessionTimeoutMin + pinEnabled
  const { settings } = useSettings();
  const timeoutMin = settings?.sessionTimeoutMin ?? 15;

  // Session lock state
  const [locked, setLocked] = useState(false);
  const [lockedAt, setLockedAt] = useState<number | null>(null);
  const [hasPin, setHasPin] = useState<boolean>(false);
  const lockedRef = useRef(false);
  const lastExtendRef = useRef<number>(0);

  // Refresh PIN status periodically (so the lock overlay knows whether
  // to show the PIN input or only the Force-unlock button).
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const r = await fetch("/api/pin");
        if (!r.ok) return;
        const data = (await r.json()) as { hasPin?: boolean };
        if (!cancelled) setHasPin(!!data.hasPin);
      } catch {
        // ignore
      }
    }
    load();
    const id = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Track user activity (mouse/keyboard/touch/scroll) -> extendSession()
  // Throttled so we don't write to localStorage on every mousemove.
  useEffect(() => {
    const onActivity = () => {
      const now = Date.now();
      if (now - lastExtendRef.current < ACTIVITY_THROTTLE_MS) return;
      lastExtendRef.current = now;
      extendSession();
    };
    for (const ev of ACTIVITY_EVENTS) {
      window.addEventListener(ev, onActivity, { passive: true });
    }
    // Initialize lastActivityAt on mount so a stale localStorage value
    // from a previous session doesn't immediately lock the user out.
    setLastActivityAt(Date.now());
    return () => {
      for (const ev of ACTIVITY_EVENTS) {
        window.removeEventListener(ev, onActivity);
      }
    };
  }, []);

  // Poll: check session timeout. If timed out:
  //  - If trading mode != manual -> switch to manual + toast warning
  //  - If PIN is set -> show lock overlay
  //  - Else -> toast warning only
  useEffect(() => {
    if (!timeoutMin || timeoutMin <= 0) return; // disabled
    const id = window.setInterval(() => {
      if (lockedRef.current) return;
      const last = getLastActivityAt();
      if (checkSessionTimeout(last, timeoutMin)) {
        lockedRef.current = true;
        setLocked(true);
        setLockedAt(Date.now());
        if (tradingMode !== "manual") {
          setTradingMode("manual");
          toast.warning(
            `Session timed out after ${timeoutMin} min idle. Trading switched to MANUAL.`
          );
        } else {
          toast.warning(
            `Session locked after ${timeoutMin} min of inactivity.`
          );
        }
      }
    }, TIMEOUT_POLL_MS);
    return () => window.clearInterval(id);
  }, [timeoutMin, tradingMode, setTradingMode]);

  // Unlock handler — reset state and refresh activity tracker.
  const handleUnlock = useCallback(() => {
    setLastActivityAt(Date.now());
    extendSession();
    lockedRef.current = false;
    setLocked(false);
    setLockedAt(null);
  }, []);

  // Force-unlock handler — switches to manual mode (extra safety).
  const handleForceManual = useCallback(() => {
    setTradingMode("manual");
  }, [setTradingMode]);

  // Bridge watchdog: hit /api/auto/bridge-watchdog every 60s.
  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        await fetch("/api/auto/bridge-watchdog", { method: "POST" });
      } catch {
        // ignore — server may be transiently unreachable
      }
    }
    tick();
    const id = window.setInterval(() => {
      if (!cancelled) tick();
    }, WATCHDOG_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Graceful shutdown — warn user before leaving/closing tab if there are open positions.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      try {
        const cached = sessionStorage.getItem("open-positions-count");
        if (cached && Number(cached) > 0) {
          e.preventDefault();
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

  return (
    <>
      {children}
      <SessionLock
        open={locked}
        onUnlock={handleUnlock}
        onForceManual={handleForceManual}
        hasPin={hasPin}
        lockedAt={lockedAt ?? undefined}
        timeoutMin={timeoutMin}
      />
      <SonnerToaster
        position="top-right"
        richColors
        closeButton
        toastOptions={{
          style: { fontSize: "var(--dm-font-base)" },
        }}
      />
    </>
  );
}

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

  // Global hotkeys (? for help, b/s/x/m/d, etc.)
  useHotkeys();

  return (
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" enableSystem={false}>
        <InnerProviders>{children}</InnerProviders>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
