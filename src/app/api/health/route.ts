import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getBridgeStatus } from "@/lib/mt5-client";
import { pingBridge } from "@/lib/bridge-health";
import { getWatchdogState } from "@/lib/bridge-watchdog";
import { db } from "@/lib/db";
import { log as logToDb } from "@/lib/log";
import { withErrorTracking } from "@/lib/error-tracking";
import { promises as fs } from "fs";
import os from "os";

export const dynamic = "force-dynamic";

// Module-level cache for log throttling (heartbeat)
let lastHealthLogAt: number | null = null;

interface HealthResponse {
  status: "ok" | "degraded" | "down";
  app: string;
  version: string;
  env: string;
  timestamp: string;
  uptimeSec: number;
  pid: number;
  // Legacy backward-compat fields (kept so older monitors/tests keep working)
  realAccount: boolean;
  broker: string;
  time: string;
  bridgeUp: boolean;
  bridgeConnected: boolean;
  dbOk: boolean;
  components: {
    app: { ok: boolean; detail: string };
    bridge: {
      ok: boolean;
      reachable: boolean;
      connected: boolean;
      detail: string;
      lastError: string | null;
      watchdog: {
        bridgeUp: boolean;
        consecutiveFailures: number;
        failureCount: number;
        lastDownAt: number | null;
        totalDowntimeMs: number;
      };
    };
    db: { ok: boolean; detail: string; latencyMs: number };
    disk: { ok: boolean; detail: string; freeBytes?: number; totalBytes?: number };
  };
}

function safeReadPackageVersion(): string {
  try {
    // Use process.env.npm_package_version (set by npm run scripts) or fallback.
    // require("../../../package.json") breaks in production builds due to webpack.
    return process.env.npm_package_version || process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

async function diskFree(targetPath: string): Promise<{ freeBytes: number; totalBytes: number } | null> {
  try {
    // Use statvfs-like info via fs.stat; if not available, fall back to os.
    const stat = await fs.stat(targetPath);
    void stat;
    // Node 18+ exposes fs.statfs on Linux. Fallback: estimate via os.
    const anyFs = fs as unknown as {
      statfs?: (p: string) => Promise<{ bavail: number; blocks: number; bsize: number }>;
    };
    if (typeof anyFs.statfs === "function") {
      const s = await anyFs.statfs(targetPath);
      return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
    }
  } catch {
    // ignore
  }
  // Fallback: total/free system memory (not disk, but best-effort signal)
  try {
    return { freeBytes: os.freemem(), totalBytes: os.totalmem() };
  } catch {
    return null;
  }
}

async function pingBridgeOnce(bridgeUrl: string) {
  const r = await getBridgeStatus(bridgeUrl);
  return {
    reachable: r.reachable,
    ok: !!(r.reachable && r.ok && r.data?.bridgeRunning),
    connected: !!(r.data?.connected),
    detail: r.ok && r.data
      ? `bridge reachable; mt5_running=${r.data.mt5Running}; connected=${r.data.connected}; login=${r.data.login ?? "?"}`
      : `bridge unreachable: ${r.error ?? "unknown"}`,
    lastError: r.error ?? null,
  };
}

export const GET = withErrorTracking(async (_req?: Request) => {
  const startedAt = Date.now();
  const s = await getSettings();
  const wd = getWatchdogState();

  // Bridge: try a fresh ping (cheap, ~5s timeout) so health reflects reality.
  const bridgePing = await pingBridgeOnce(s.mt5BridgeUrl);
  // Also refresh the bridge-health tracker (kept for legacy consumers).
  try {
    await pingBridge(s.mt5BridgeUrl);
  } catch {
    // ignore
  }

  // DB: best-effort count query
  let dbOk = false;
  let dbDetail = "unknown";
  let dbLatencyMs = 0;
  try {
    const t0 = Date.now();
    await db.setting.count();
    dbLatencyMs = Date.now() - t0;
    dbOk = true;
    dbDetail = `ok (${dbLatencyMs}ms)`;
  } catch (e) {
    dbDetail = `error: ${e instanceof Error ? e.message : String(e)}`;
  }

  // Disk: best-effort on the project dir
  const projectDir = process.cwd();
  const disk = await diskFree(projectDir);
  const diskOk = disk ? disk.freeBytes > 100 * 1024 * 1024 : true; // warn if <100MB free
  const diskDetail = disk
    ? `free ${Math.round((disk.freeBytes / (1024 * 1024))).toLocaleString()}MB / total ${Math.round((disk.totalBytes / (1024 * 1024))).toLocaleString()}MB`
    : "disk info unavailable";

  // Build component snapshot
  const components: HealthResponse["components"] = {
    app: { ok: true, detail: `uptime ${Math.round(process.uptime())}s` },
    bridge: {
      ok: bridgePing.ok && bridgePing.connected,
      reachable: bridgePing.reachable,
      connected: bridgePing.connected,
      detail: bridgePing.detail,
      lastError: bridgePing.lastError,
      watchdog: {
        bridgeUp: wd.bridgeUp,
        consecutiveFailures: wd.consecutiveFailures,
        failureCount: wd.failureCount,
        lastDownAt: wd.lastDownAt,
        totalDowntimeMs: wd.totalDowntimeMs,
      },
    },
    db: { ok: dbOk, detail: dbDetail, latencyMs: dbLatencyMs },
    disk: {
      ok: diskOk,
      detail: diskDetail,
      freeBytes: disk?.freeBytes,
      totalBytes: disk?.totalBytes,
    },
  };

  // Overall status: bridge is "important" but not "critical" for the
  // top-level status field — when only the bridge is down, the app and
  // DB are still functional so we report "degraded" (HTTP 200). When app
  // or DB is down we report "down" (HTTP 503).
  const criticalOk = components.app.ok && components.db.ok;
  const allOk = criticalOk && components.bridge.ok;
  const status: HealthResponse["status"] = allOk ? "ok" : criticalOk ? "degraded" : "down";

  const timestamp = new Date().toISOString();
  const body: HealthResponse = {
    status,
    app: "finex-trader",
    version: safeReadPackageVersion(),
    env: process.env.NODE_ENV || "development",
    timestamp,
    uptimeSec: Math.round(process.uptime()),
    pid: process.pid,
    // Legacy backward-compat fields
    realAccount: true,
    broker: "FINEX Indonesia",
    time: timestamp,
    bridgeUp: components.bridge.ok,
    bridgeConnected: components.bridge.connected,
    dbOk: components.db.ok,
    components,
  };

  // Persist a low-frequency heartbeat log (best-effort) — at most one row
  // per ~5 minutes to avoid log bloat.
  try {
    const now = Date.now();
    if (now - (lastHealthLogAt ?? 0) > 5 * 60 * 1000) {
      lastHealthLogAt = now;
      void logToDb(
        status === "ok" ? "info" : status === "degraded" ? "warn" : "error",
        "system",
        `health: ${status} (bridge=${components.bridge.ok ? "up" : "down"}, db=${components.db.ok ? "up" : "down"})`,
        {
          bridgeUp: components.bridge.ok,
          dbUp: components.db.ok,
          bridgeConnected: components.bridge.connected,
          uptimeSec: body.uptimeSec,
          responseMs: Date.now() - startedAt,
        }
      ).catch(() => undefined);
    }
  } catch {
    // ignore
  }

  // HTTP 200 if app+db are OK (critical components), 503 if any critical component down.
  // Bridge being downgraded is "degraded" but not 503 since the app still serves.
  const httpStatus = criticalOk ? 200 : 503;
  return NextResponse.json(body, { status: httpStatus });
});
