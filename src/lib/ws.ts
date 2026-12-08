/**
 * Server-Sent Events hub for real-time price/position/session pushes.
 * Single in-memory broadcast bus (sufficient for a single-instance deployment).
 */

type Listener = (event: string, data: unknown) => void;

const listeners = new Set<Listener>();

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function broadcast(event: string, data: unknown): void {
  for (const fn of listeners) {
    try {
      fn(event, data);
    } catch {
      // ignore broken listeners
    }
  }
}

export function listenerCount(): number {
  return listeners.size;
}

export interface SseEvent {
  event: string;
  data: unknown;
}
