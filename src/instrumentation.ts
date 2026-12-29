/**
 * Next.js instrumentation hook — runs ONCE per server process (dev + prod).
 * Starts the internal scheduler so the /api/auto/* safety jobs (equity kill,
 * daily stop, reconciliation, trailing, alerts, Telegram) actually run
 * without any external Windows Task Scheduler setup.
 *
 * Disable with FINEX_DISABLE_SCHEDULER=1 (tests, one-off scripts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("@/lib/scheduler");
    startScheduler();
  }
}
