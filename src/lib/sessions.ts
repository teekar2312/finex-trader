import type { SessionInfo, SessionState } from "@/types";

// Trading sessions in UTC hours. endUtc < startUtc means overnight (wraps past 24).
export const SESSIONS: SessionInfo[] = [
  { id: "sydney", name: "Sydney", region: "Pasific", startUtc: 22, endUtc: 7, color: "#0891b2" },
  { id: "tokyo", name: "Tokyo", region: "Asia", startUtc: 0, endUtc: 9, color: "#7c3aed" },
  { id: "london", name: "London", region: "Europe", startUtc: 8, endUtc: 17, color: "#16a34a" },
  { id: "newyork", name: "New York", region: "America", startUtc: 13, endUtc: 22, color: "#d97706" },
];

export const OVERLAPS = [
  { name: "Sydney-Tokyo", sessions: ["sydney", "tokyo"], startUtc: 0, endUtc: 7 },
  { name: "London-New York", sessions: ["london", "newyork"], startUtc: 13, endUtc: 17 },
];

/** Does a session with [start, end) contain the decimal UTC hour? Handles overnight wrap. */
export function sessionActiveAt(s: SessionInfo, utcHour: number): boolean {
  if (s.startUtc < s.endUtc) {
    return utcHour >= s.startUtc && utcHour < s.endUtc;
  }
  // wraps midnight, e.g. 22 -> 7
  return utcHour >= s.startUtc || utcHour < s.endUtc;
}

function overlapActiveAt(startUtc: number, endUtc: number, utcHour: number): boolean {
  return utcHour >= startUtc && utcHour < endUtc;
}

/** Next time (UTC) a given hour-of-day occurs after `from`. */
function nextOccurrence(hour: number, from: Date): Date {
  const d = new Date(from);
  d.setUTCHours(hour, 0, 0, 0);
  if (d.getTime() <= from.getTime()) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d;
}

function isWeekendUtc(date: Date): boolean {
  const day = date.getUTCDay(); // 0 Sun ... 6 Sat
  return day === 0 || day === 6;
}

/**
 * Build the full session state for a given UTC instant.
 *
 * `enabledSessions` (optional): if provided, only sessions whose id is in the
 * list are considered "active" for trading. If undefined or empty, all four
 * sessions are enabled (backward-compatible default).
 */
export function getSessionState(
  nowUtc: Date = new Date(),
  enabledSessions?: string[]
): SessionState {
  const utcHour =
    nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60 + nowUtc.getUTCSeconds() / 3600;
  const weekend = isWeekendUtc(nowUtc);

  // Resolve effective enabled set: empty/undefined => all enabled.
  const allIds = SESSIONS.map((s) => s.id);
  const enabledSet = new Set(
    !enabledSessions || enabledSessions.length === 0 ? allIds : enabledSessions
  );

  const activeSessions = SESSIONS.filter((s) => sessionActiveAt(s, utcHour));
  const activeEnabledSessions = activeSessions.filter((s) => enabledSet.has(s.id));
  const overlaps = OVERLAPS.filter((o) => overlapActiveAt(o.startUtc, o.endUtc, utcHour));

  let tradingAllowed = true;
  let blockReason: string | null = null;

  if (weekend) {
    tradingAllowed = false;
    blockReason = "Weekend (Sat/Sun UTC) - market closed";
  } else if (activeEnabledSessions.length === 0) {
    tradingAllowed = false;
    if (activeSessions.length > 0) {
      // Some session is open in the market but user has disabled it.
      const open = activeSessions.map((s) => s.name).join(", ");
      blockReason = `Active session(s) ${open} are disabled in Settings. Enable one of them to trade.`;
    } else {
      blockReason = "Outside active trading session";
    }
  }

  // Find next session opening (only among enabled sessions).
  let nextSession: SessionState["nextSession"] = null;
  if (activeEnabledSessions.length === 0 && !weekend) {
    const upcoming = SESSIONS.filter((s) => enabledSet.has(s.id))
      .map((s) => {
        const at = nextOccurrence(s.startUtc, nowUtc);
        // If the session is currently open in the market but disabled, skip to next day's occurrence.
        if (sessionActiveAt(s, utcHour) && !enabledSet.has(s.id)) {
          at.setUTCDate(at.getUTCDate() + 1);
        }
        return { s, at };
      })
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    if (upcoming.length) nextSession = { name: upcoming[0].s.name, opensAtUtc: upcoming[0].at };
  } else if (weekend) {
    // Next Monday 00:00 UTC (Tokyo open)
    const d = new Date(nowUtc);
    const day = d.getUTCDay();
    let add = (1 - day + 7) % 7; // days until Monday
    if (add === 0 && d.getUTCHours() === 0 && d.getUTCMinutes() === 0) add = 0;
    if (add === 0 && d.getTime() > new Date(d).setUTCHours(0, 0, 0, 0)) add = 7;
    d.setUTCDate(d.getUTCDate() + (add === 0 ? 7 : add));
    d.setUTCHours(0, 0, 0, 0);
    nextSession = { name: "Tokyo (weekly open)", opensAtUtc: d };
  }

  const nowJakarta = new Date(nowUtc.getTime() + 7 * 3600 * 1000);

  return {
    nowUtc,
    nowJakarta,
    utcHour,
    isWeekend: weekend,
    activeSessions,
    overlaps,
    tradingAllowed,
    blockReason,
    nextSession,
  };
}

/** For each session, compute its display band on a 0-24 axis (start %, width %). */
export function sessionBands() {
  return SESSIONS.map((s) => {
    let leftPct: number;
    let widthPct: number;
    if (s.startUtc < s.endUtc) {
      leftPct = (s.startUtc / 24) * 100;
      widthPct = ((s.endUtc - s.startUtc) / 24) * 100;
    } else {
      // overnight: two segments
      leftPct = (s.startUtc / 24) * 100;
      widthPct = ((24 - s.startUtc) / 24) * 100;
    }
    return { ...s, leftPct, widthPct, wraps: s.startUtc > s.endUtc };
  });
}

export function overlapBands() {
  return OVERLAPS.map((o) => ({
    ...o,
    leftPct: (o.startUtc / 24) * 100,
    widthPct: ((o.endUtc - o.startUtc) / 24) * 100,
  }));
}
