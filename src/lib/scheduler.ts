import { getSettings } from "@/lib/settings";
import { log } from "@/lib/log";

/**
 * Internal scheduler (Tier-1 feature).
 *
 * Previously the /api/auto/* cron endpoints required an EXTERNAL scheduler
 * (Windows Task Scheduler) that was never configured in-repo — so daily-stop
 * flatten, session-end flatten, trailing and reconciliation silently never
 * ran. This module runs those jobs in-process with setInterval, started once
 * per Node server via src/instrumentation.ts (Next.js register hook).
 *
 * Jobs (intervals tuned for scalping):
 *   reconcile        30s  — sync broker-side closes into the Trade table
 *   close-check      60s  — equity kill, daily stop, weekend, max-hold, news protection
 *   trailing-check   15s  — fallback trailing for bridges without the fast loop
 *   alerts-check     60s  — price alert triggers
 *   watchdog         60s  — bridge health + auto-recovery
 *   telegram-poll     3s  — inbound Telegram commands (when enabled)
 *   candle-sync      15m  — persist M15 history to SQLite
 *
 * Kill switch: FINEX_DISABLE_SCHEDULER=1 env var, or schedulerEnabled=false
 * in Settings (re-read every tick, so the UI toggle takes effect live).
 */

export interface SchedulerJobStatus {
  name: string;
  intervalMs: number;
  lastRunAt: number | null;
  lastDurationMs: number | null;
  lastError: string | null;
  runs: number;
  errors: number;
  running: boolean;
}

interface Job {
  name: string;
  intervalMs: number;
  fn: () => Promise<unknown>;
  lastRunAt: number | null;
  lastDurationMs: number | null;
  lastError: string | null;
  runs: number;
  errors: number;
  running: boolean;
  timer?: ReturnType<typeof setInterval>;
}

interface SchedulerGlobal {
  __finexScheduler?: {
    jobs: Job[];
    started: boolean;
  };
}

const G = globalThis as unknown as SchedulerGlobal;

function state() {
  if (!G.__finexScheduler) G.__finexScheduler = { jobs: [], started: false };
  return G.__finexScheduler;
}

async function runJob(job: Job) {
  if (job.running) return; // never overlap a slow job with the next tick
  job.running = true;
  const t0 = Date.now();
  try {
    await job.fn();
    job.lastError = null;
  } catch (e) {
    job.errors++;
    job.lastError = e instanceof Error ? e.message : String(e);
    // Keep scheduler noise out of the log flood: log first failure of each job only.
    if (job.errors === 1) {
      await log("warn", "system", `Scheduler job '${job.name}' failed`, { error: job.lastError }).catch(() => {});
    }
  } finally {
    job.lastDurationMs = Date.now() - t0;
    job.lastRunAt = Date.now();
    job.runs++;
    job.running = false;
  }
}

async function enabledNow(): Promise<boolean> {
  if (process.env.FINEX_DISABLE_SCHEDULER === "1") return false;
  try {
    const s = await getSettings();
    return s.schedulerEnabled !== false;
  } catch {
    return false; // settings unavailable (e.g. DB locked at boot) — skip tick
  }
}

/** Define + start all jobs. Idempotent: safe under Next.js dev HMR reloads. */
export function startScheduler(): void {
  const st = state();
  if (st.started) return;
  st.started = true;

  // Lazy route imports: instrumentation runs before the DB may be fully
  // initialized, and this keeps cold boot cheap.
  const jobs: Array<Omit<Job, "lastRunAt" | "lastDurationMs" | "lastError" | "runs" | "errors" | "running" | "timer">> = [
    {
      name: "reconcile",
      intervalMs: 30_000,
      fn: async () => {
        const { reconcilePositions } = await import("@/lib/reconciliation");
        await reconcilePositions();
      },
    },
    {
      name: "close-check",
      intervalMs: 60_000,
      fn: async () => {
        const { POST } = await import("@/app/api/auto/close-check/route");
        await POST();
      },
    },
    {
      name: "trailing-check",
      intervalMs: 15_000,
      fn: async () => {
        const { POST } = await import("@/app/api/auto/trailing-check/route");
        await POST();
      },
    },
    {
      name: "alerts-check",
      intervalMs: 60_000,
      fn: async () => {
        const { POST } = await import("@/app/api/auto/alerts-check/route");
        await POST();
      },
    },
    {
      name: "watchdog",
      intervalMs: 60_000,
      fn: async () => {
        const { POST } = await import("@/app/api/auto/bridge-watchdog/route");
        await POST();
      },
    },
    {
      name: "telegram-poll",
      intervalMs: 3_000,
      fn: async () => {
        const { pollTelegramCommands } = await import("@/lib/telegram-bot");
        await pollTelegramCommands();
      },
    },
    {
      name: "candle-sync",
      intervalMs: 15 * 60_000,
      fn: async () => {
        const { POST } = await import("@/app/api/auto/candle-sync/route");
        await POST();
      },
    },
  ];

  for (const def of jobs) {
    const job: Job = {
      ...def,
      lastRunAt: null,
      lastDurationMs: null,
      lastError: null,
      runs: 0,
      errors: 0,
      running: false,
    };
    st.jobs.push(job);
    // Stagger first runs so the boot tick doesn't fire everything at once.
    const firstDelay = 5_000 + st.jobs.length * 2_000;
    setTimeout(() => {
      void enabledNow().then((on) => {
        if (on) void runJob(job);
      });
      job.timer = setInterval(() => {
        void enabledNow().then((on) => {
          if (on) void runJob(job);
        });
      }, job.intervalMs);
      // Do not keep the process alive purely for the scheduler (standalone
      // server keeps it alive anyway; tests/vitest exit cleanly).
      if (typeof job.timer === "object" && job.timer && "unref" in job.timer) {
        (job.timer as unknown as { unref: () => void }).unref();
      }
    }, firstDelay);
  }

  void log("info", "system", "Internal scheduler started", {
    jobs: jobs.map((j) => `${j.name}@${j.intervalMs / 1000}s`),
  }).catch(() => {});
}

/** Snapshot for /api/scheduler/status and the UI indicator. */
export function getSchedulerStatus(): {
  started: boolean;
  enabled: boolean;
  jobs: SchedulerJobStatus[];
} {
  const st = state();
  return {
    started: st.started,
    enabled: process.env.FINEX_DISABLE_SCHEDULER !== "1",
    jobs: st.jobs.map((j) => ({
      name: j.name,
      intervalMs: j.intervalMs,
      lastRunAt: j.lastRunAt,
      lastDurationMs: j.lastDurationMs,
      lastError: j.lastError,
      runs: j.runs,
      errors: j.errors,
      running: j.running,
    })),
  };
}
