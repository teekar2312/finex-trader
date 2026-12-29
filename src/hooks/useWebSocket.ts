"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

export interface WsEvent {
  event: string;
  data: unknown;
}

/**
 * Connect to the SSE hub at /api/ws. Returns the latest event and a connection flag.
 * Reconnects automatically on error.
 *
 * Server-pushed events also drive react-query cache invalidation so the UI
 * updates immediately (not only on the next poll):
 *   position / position-modified -> positions, risk, account, closed trades
 *   pending-order                -> pending orders table
 *   kill-switch                  -> kill switch state
 *   bridge-up / bridge-down      -> bridge health card
 */
export function useWebSocket() {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<WsEvent | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      if (stopped) return;
      const es = new EventSource("/api/ws");
      esRef.current = es;
      es.onopen = () => setConnected(true);
      es.onerror = () => {
        setConnected(false);
        es.close();
        if (!stopped) retry = setTimeout(connect, 3000);
      };
      const handle = (e: MessageEvent) => {
        let data: unknown = e.data;
        try {
          data = JSON.parse(e.data);
        } catch {
          // keep raw
        }
        setLastEvent({ event: e.type || "message", data });

        // Event-driven cache invalidation: the server already pushed the
        // change, so refetch the affected queries right away.
        switch (e.type) {
          case "position":
          case "position-modified":
            qc.invalidateQueries({ queryKey: ["mt5-positions"] });
            qc.invalidateQueries({ queryKey: ["risk-status"] });
            qc.invalidateQueries({ queryKey: ["mt5-account"] });
            qc.invalidateQueries({ queryKey: ["trades-closed"] });
            break;
          case "pending-order":
            qc.invalidateQueries({ queryKey: ["mt5-pending-orders"] });
            break;
          case "kill-switch":
            qc.invalidateQueries({ queryKey: ["kill-switch"] });
            break;
          case "bridge-up":
          case "bridge-down":
            qc.invalidateQueries({ queryKey: ["bridge-health"] });
            break;
        }
      };
      const events = [
        "hello",
        "ping",
        "tick",
        "position",
        "position-modified",
        "pending-order",
        "kill-switch",
        "bridge-up",
        "bridge-down",
      ];
      for (const ev of events) es.addEventListener(ev, handle as EventListener);
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      esRef.current?.close();
    };
  }, [qc]);

  return { connected, lastEvent };
}
