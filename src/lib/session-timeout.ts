"use client";

/**
 * Session inactivity timeout helpers.
 *
 * Tracks the last user activity timestamp in memory and (when available) in
 * localStorage so it survives page reloads. The Providers component listens
 * for mouse/keyboard/touch events and calls `extendSession()` on each.
 *
 * `checkSessionTimeout()` is polled by Providers on an interval and decides
 * whether the current session has timed out.
 *
 * The timeout length (in minutes) is read from settings via the caller —
 * `0` means "disabled".
 */

const STORAGE_KEY = "finex-session-last-activity";

let lastActivityAt: number = Date.now();

/** Initialize from localStorage on first import (client-only). */
function loadInitial(): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) {
        lastActivityAt = n;
      }
    }
  } catch {
    // localStorage may be unavailable (private mode); ignore
  }
}

if (typeof window !== "undefined") {
  loadInitial();
}

/** Current last-activity timestamp (ms since epoch). */
export function getLastActivityAt(): number {
  return lastActivityAt;
}

/**
 * Returns true if the session has timed out (i.e. the time elapsed since
 * `lastActivityAt` exceeds `timeoutMin` minutes).
 *
 * `timeoutMin <= 0` disables the timeout (always returns false).
 */
export function checkSessionTimeout(
  lastActivityAt: number,
  timeoutMin: number
): boolean {
  if (!Number.isFinite(timeoutMin) || timeoutMin <= 0) return false;
  const elapsedMs = Date.now() - lastActivityAt;
  const timeoutMs = timeoutMin * 60 * 1000;
  return elapsedMs >= timeoutMs;
}

/**
 * Refresh the last-activity timestamp to "now".
 *
 * Writes to localStorage (best-effort) so the timer survives reloads.
 */
export function extendSession(): number {
  lastActivityAt = Date.now();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(lastActivityAt));
    } catch {
      // ignore
    }
  }
  return lastActivityAt;
}

/** Force-set the last-activity timestamp (e.g. after successful unlock). */
export function setLastActivityAt(ts: number): void {
  lastActivityAt = ts;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(ts));
    } catch {
      // ignore
    }
  }
}

/** Format the remaining idle time as a human-readable countdown string. */
export function formatRemaining(timeoutMin: number): string {
  if (timeoutMin <= 0) return "disabled";
  const remainingMs = timeoutMin * 60 * 1000 - (Date.now() - lastActivityAt);
  if (remainingMs <= 0) return "expired";
  const totalSec = Math.floor(remainingMs / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
