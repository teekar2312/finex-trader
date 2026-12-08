import { getBridgeStatus } from "@/lib/mt5-client";
import { getSettings } from "@/lib/settings";
import { broadcast } from "@/lib/ws";
import { notify } from "@/lib/notifications";
import { log } from "@/lib/log";

/**
 * Bridge watchdog — single-instance server-side loop that pings the MT5
 * bridge on an interval and tracks consecutive failures.
 *
 * Behaviour:
 *  - If 3 consecutive pings fail -> broadcast "bridge-down" + notify(...)
 *  - If was down and now up        -> broadcast "bridge-up" + notify(...)
 *  - Tracks: lastDownAt, totalDowntimeMs, failureCount
 *
 * Since Next.js doesn't have true background workers, the watchdog is
 * driven by the frontend polling /api/auto/bridge-watchdog every 60s.
 * Each call runs ONE check cycle.
 */

export interface WatchdogState {
  bridgeUp: boolean;
  consecutiveFailures: number;
  /** Number of consecutive successful checks since last failure. */
  consecutiveSuccesses: number;
  lastCheckAt: number | null;
  lastDownAt: number | null;
  lastUpAt: number | null;
  /** Cumulative downtime in ms across all outages since process start. */
  totalDowntimeMs: number;
  /** Total number of failed checks since process start. */
  failureCount: number;
  /** True once we've crossed the 3-failure threshold at least once. */
  notifiedDown: boolean;
  lastError: string | null;
}

const FAILURE_THRESHOLD = 3;

let state: WatchdogState = {
  bridgeUp: true,
  consecutiveFailures: 0,
  consecutiveSuccesses: 0,
  lastCheckAt: null,
  lastDownAt: null,
  lastUpAt: null,
  totalDowntimeMs: 0,
  failureCount: 0,
  notifiedDown: false,
  lastError: null,
};

/** Snapshot the current watchdog state (immutable). */
export function getWatchdogState(): WatchdogState {
  return { ...state };
}

/**
 * Run one watchdog check cycle. Called by /api/auto/bridge-watchdog on
 * each frontend poll (every ~60s).
 */
export async function runWatchdogCycle(): Promise<WatchdogState> {
  let bridgeUrl = "http://localhost:8787";
  try {
    const s = await getSettings();
    if (s?.mt5BridgeUrl) bridgeUrl = s.mt5BridgeUrl;
  } catch {
    // settings may be unavailable; fall back to default
  }

  const startedAt = Date.now();
  const r = await getBridgeStatus(bridgeUrl);
  const up = !!(r.reachable && r.ok && r.data?.bridgeRunning);
  state.lastCheckAt = startedAt;

  if (up) {
    state.consecutiveFailures = 0;
    state.consecutiveSuccesses += 1;
    state.lastError = null;
    const wasDown = !state.bridgeUp;
    state.bridgeUp = true;
    state.lastUpAt = startedAt;

    if (wasDown) {
      // Bridge just came back up.
      if (state.lastDownAt) {
        const downMs = startedAt - state.lastDownAt;
        state.totalDowntimeMs += downMs;
        void log(
          "info",
          "mt5",
          `Bridge recovered after ${Math.round(downMs / 1000)}s of downtime`,
          {
            downMs,
            totalDowntimeMs: state.totalDowntimeMs,
            failureCount: state.failureCount,
          }
        );
      }
      broadcast("bridge-up", {
        recoveredAt: startedAt,
        downtimeMs: state.lastDownAt ? startedAt - state.lastDownAt : 0,
        totalDowntimeMs: state.totalDowntimeMs,
        failureCount: state.failureCount,
      });
      if (state.notifiedDown) {
        void notify(
          "bridge_reconnect",
          `*Bridge reconnected*\nMT5 bridge is back online after ${state.lastDownAt ? Math.round((startedAt - state.lastDownAt) / 1000) : 0}s of downtime.`
        ).catch(() => undefined);
        state.notifiedDown = false;
      }
      state.lastDownAt = null;
    }
  } else {
    state.consecutiveFailures += 1;
    state.consecutiveSuccesses = 0;
    state.failureCount += 1;
    state.lastError = r.error ?? "bridge unreachable";
    const wasUp = state.bridgeUp;

    if (state.consecutiveFailures >= FAILURE_THRESHOLD) {
      state.bridgeUp = false;
      if (wasUp || state.lastDownAt === null) {
        state.lastDownAt = startedAt;
      }
      // Only notify once per outage
      if (!state.notifiedDown) {
        state.notifiedDown = true;
        void log(
          "error",
          "mt5",
          `Bridge down: ${state.consecutiveFailures} consecutive failures`,
          { error: state.lastError, failureCount: state.failureCount }
        ).catch(() => undefined);
        broadcast("bridge-down", {
          downAt: state.lastDownAt,
          consecutiveFailures: state.consecutiveFailures,
          error: state.lastError,
          failureCount: state.failureCount,
        });
        void notify(
          "bridge_disconnect",
          `*Bridge disconnected*\nMT5 bridge has failed ${state.consecutiveFailures} consecutive health checks.\nError: ${state.lastError}\nAuto-execution is suspended until the bridge recovers.`
        ).catch(() => undefined);
      }
    } else {
      // Below threshold — log warn but don't notify yet
      void log(
        "warn",
        "mt5",
        `Bridge check failed (${state.consecutiveFailures}/${FAILURE_THRESHOLD})`,
        { error: state.lastError }
      ).catch(() => undefined);
    }
  }

  return getWatchdogState();
}
