import { subscribe } from "@/lib/ws";

export const dynamic = "force-dynamic";

/**
 * Server-Sent Events endpoint. Clients connect with EventSource("/api/ws").
 * Server broadcasts "tick", "position", "session" events via the ws hub.
 */
export async function GET() {
  const encoder = new TextEncoder();
  // `cleanup` is assigned inside start(); cancel() calls it. Declared here so
  // cancel() can reference it without touching the stream const (avoids TDZ).
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        try {
          controller.enqueue(encoder.encode(payload));
        } catch {
          closed = true;
        }
      };
      send("hello", { time: new Date().toISOString(), msg: "FINEX SSE connected" });

      const unsub = subscribe(send);
      const heartbeat = setInterval(() => send("ping", { time: Date.now() }), 25000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsub();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
