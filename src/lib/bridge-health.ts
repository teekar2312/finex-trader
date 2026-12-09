import { getBridgeStatus } from "@/lib/mt5-client";
import type { BridgeHealth } from "@/types";

/**
 * In-memory bridge-health tracker. We keep our own internal counters and
 * project them onto the public `BridgeHealth` shape expected by the FE.
 */
interface InternalState {
  reachable: boolean;
  lastPingAt: number | null;
  lastError: string | null;
  consecutiveFailures: number;
  uptimeStartedAt: number | null;
  totalUptimeMs: number;
  totalChecks: number;
  failedChecks: number;
  lastLatencyMs: number;
  lastSlippagePips: number;
}

let state: InternalState = {
  reachable: false,
  lastPingAt: null,
  lastError: null,
  consecutiveFailures: 0,
  uptimeStartedAt: null,
  totalUptimeMs: 0,
  totalChecks: 0,
  failedChecks: 0,
  lastLatencyMs: 0,
  lastSlippagePips: 0,
};

let lastReachable = false;
let uptimeStart: number | null = null;

/** Map internal counters to the public BridgeHealth shape. */
function toHealth(): BridgeHealth {
  const totalUptime = state.totalUptimeMs + (uptimeStart !== null ? Date.now() - uptimeStart : 0);
  const uptimePct = state.totalChecks > 0
    ? Math.round(((state.totalChecks - state.failedChecks) / state.totalChecks) * 1000) / 10
    : 0;
  void totalUptime;
  const status: BridgeHealth["status"] = state.reachable
    ? "connected"
    : state.consecutiveFailures > 0 && state.consecutiveFailures < 5
      ? "reconnecting"
      : "disconnected";
  const retryInSec = !state.reachable
    ? Math.min(30, Math.max(2, state.consecutiveFailures * 2))
    : undefined;
  return {
    status,
    uptimePct,
    avgLatencyMs: state.lastLatencyMs || undefined,
    avgSlippagePips: state.lastSlippagePips || undefined,
    lastError: state.lastError,
    retryInSec,
  };
}

/**
 * Ping the bridge /status endpoint and update internal health state.
 * Returns the freshly-updated public snapshot.
 */
export async function pingBridge(bridgeUrl: string): Promise<BridgeHealth> {
  const now = Date.now();
  state.totalChecks++;
  const start = now;
  const r = await getBridgeStatus(bridgeUrl);
  const after = Date.now();
  state.lastLatencyMs = after - start;
  state.lastPingAt = now;
  if (r.reachable && r.ok) {
    state.reachable = true;
    state.lastError = null;
    state.consecutiveFailures = 0;
    if (!lastReachable || uptimeStart === null) {
      uptimeStart = now;
    }
    lastReachable = true;
  } else {
    state.reachable = false;
    state.lastError = r.error ?? "bridge unreachable";
    state.consecutiveFailures++;
    state.failedChecks++;
    if (lastReachable && uptimeStart !== null) {
      state.totalUptimeMs += now - uptimeStart;
      uptimeStart = null;
    }
    lastReachable = false;
  }
  state.uptimeStartedAt = uptimeStart;
  return toHealth();
}

/** Return the current (cached) public health snapshot. */
export function getBridgeHealth(): BridgeHealth {
  return toHealth();
}
