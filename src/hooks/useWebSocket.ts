"use client";

import { useEffect, useRef, useState } from "react";

export interface WsEvent {
  event: string;
  data: unknown;
}

/**
 * Connect to the SSE hub at /api/ws. Returns the latest event and a connection flag.
 * Reconnects automatically on error.
 */
export function useWebSocket() {
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<WsEvent | null>(null);
  const esRef = useRef<EventSource | null>(null);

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
      };
      const events = ["hello", "ping", "tick", "position", "session"];
      for (const ev of events) es.addEventListener(ev, handle as EventListener);
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      esRef.current?.close();
    };
  }, []);

  return { connected, lastEvent };
}
