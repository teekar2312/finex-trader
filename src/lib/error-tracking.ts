import { log as logToDb } from "@/lib/log";

/**
 * Error tracking facade.
 *
 * Always logs errors to the local DB (Log table with level=error).
 * If `SENTRY_DSN` is configured in the environment, also forwards events
 * to Sentry via the (lazily-initialized) @sentry/node client.
 *
 * API route handlers should be wrapped with `withErrorTracking()` so any
 * thrown error is captured before a 500 is returned.
 */

type SentryLike = {
  captureException: (e: unknown, ctx?: Record<string, unknown>) => void;
  captureMessage: (msg: string, level?: string) => void;
};

let sentry: SentryLike | null = null;
let sentryInitAttempted = false;

/**
 * Lazily import and initialize @sentry/node if SENTRY_DSN is set.
 * Safe to call from server code only.
 */
async function ensureSentry(): Promise<SentryLike | null> {
  if (sentryInitAttempted) return sentry;
  sentryInitAttempted = true;

  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return null;

  try {
    // Dynamic import keeps Sentry out of the bundle when DSN is unset.
    const mod = await import("@sentry/node");
    mod.init({
      dsn,
      environment: process.env.NODE_ENV || "development",
      tracesSampleRate: 0,
      enabled: !!dsn,
    });
    sentry = {
      captureException: (e, ctx) => {
        try {
          if (ctx) mod.captureException(e, { extra: ctx });
          else mod.captureException(e);
        } catch {
          // never let sentry throw
        }
      },
      captureMessage: (msg, level) => {
        try {
          mod.captureMessage(msg, (level as never) || "info");
        } catch {
          // never let sentry throw
        }
      },
    };
    console.log("[error-tracking] Sentry initialized (DSN set).");
  } catch {
    // @sentry/node not installed or init failed — degrade to DB-only logging.
    console.warn("[error-tracking] Sentry init failed; falling back to DB-only logging.");
  }
  return sentry;
}

/** Capture an error: write to DB + forward to Sentry if configured. */
export async function captureError(
  error: unknown,
  context?: Record<string, unknown>
): Promise<void> {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "string"
        ? error
        : "Unknown error";

  const meta: Record<string, unknown> = { ...(context ?? {}) };
  if (error instanceof Error && error.stack) {
    meta.stack = error.stack;
  }

  // 1) DB log (always — must never throw)
  try {
    await logToDb("error", "system", message, meta);
  } catch {
    // logging must never break the request
  }

  // 2) Sentry (best-effort, only if DSN configured)
  try {
    const s = await ensureSentry();
    s?.captureException(error, context);
  } catch {
    // ignore
  }
}

/** Capture a message: write to DB + forward to Sentry if configured. */
export async function captureMessage(
  msg: string,
  level: "info" | "warn" | "error" = "info",
  context?: Record<string, unknown>
): Promise<void> {
  try {
    await logToDb(level, "system", msg, context);
  } catch {
    // ignore
  }
  try {
    const s = await ensureSentry();
    s?.captureMessage(msg, level);
  } catch {
    // ignore
  }
}

/**
 * Higher-order function that wraps a Next.js API route handler so any
 * thrown error is captured by captureError() before a 500 is returned.
 *
 * Usage:
 *   export const POST = withErrorTracking(async (req) => { ... });
 */
export function withErrorTracking<TArgs extends unknown[], TResult>(
  handler: (...args: TArgs) => Promise<TResult>
): (...args: TArgs) => Promise<TResult | Response> {
  return async (...args: TArgs) => {
    try {
      return await handler(...args);
    } catch (e) {
      // Build a useful context from the request if the first arg looks like one
      const ctx: Record<string, unknown> = {
        route: "<unknown>",
      };
      const maybeReq = args[0];
      if (
        maybeReq &&
        typeof maybeReq === "object" &&
        "method" in maybeReq &&
        "url" in maybeReq
      ) {
        const req = maybeReq as Request;
        ctx.method = req.method;
        try {
          ctx.url = req.url;
          const u = new URL(req.url);
          ctx.route = u.pathname;
        } catch {
          // ignore
        }
      }
      await captureError(e, ctx);
      // Return a JSON 500 response. The caller is responsible for not
      // already having returned a Response in the happy path.
      const message = e instanceof Error ? e.message : "Internal Server Error";
      return new Response(
        JSON.stringify({ error: message, captured: true }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
  };
}
