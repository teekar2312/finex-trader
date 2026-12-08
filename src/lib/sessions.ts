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
 */
export function getSessionState(nowUtc: Date = new Date()): SessionState {
  const utcHour =
    nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60 + nowUtc.getUTCSeconds() / 3600;
  const weekend = isWeekendUtc(nowUtc);

  const activeSessions = SESSIONS.filter((s) => sessionActiveAt(s, utcHour));
  const overlaps = OVERLAPS.filter((o) => overlapActiveAt(o.startUtc, o.endUtc, utcHour));

  let tradingAllowed = true;
  let blockReason: string | null = null;

  if (weekend) {
    tradingAllowed = false;
    blockReason = "Weekend (Sat/Sun UTC) - market closed";
  } else if (activeSessions.length === 0) {
    tradingAllowed = false;
    blockReason = "Outside active trading session";
  }

  // Find next session opening
  let nextSession: SessionState["nextSession"] = null;
  if (activeSessions.length === 0 && !weekend) {
    const upcoming = SESSIONS.map((s) => {
      const at = nextOccurrence(s.startUtc, nowUtc);
      return { s, at };
    }).sort((a, b) => a.at.getTime() - b.at.getTime());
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
