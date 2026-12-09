import type { SessionInfo, SessionState } from "@/types";

// Trading sessions in UTC hours. endUtc < startUtc means overnight (wraps past 24).
export const SESSIONS: SessionInfo[] = [
  { id: "sydney", name: "Sydney", region: "Pasific", startUtc: 22, endUtc: 7, color: "#0891b2" },
  { id: "tokyo", name: "Tokyo", region: "Asia", startUtc: 0, endUtc: 9, color: "#7c3aed" },
  { id: "london", name: "London", region: "Europe", startUtc: 8, endUtc: 17, color: "#16a34a" },
  { id: "newyork", name: "New York", region: "America", startUtc: 13, endUtc: 22, color: "#d97706" },
];

export const OVERLAPS: { id: string; name: string; sessions: string[]; startUtc: number; endUtc: number; color: string }[] = [
  { id: "sydney-tokyo", name: "Sydney-Tokyo", sessions: ["sydney", "tokyo"], startUtc: 0, endUtc: 7, color: "#0ea5e9" },
  { id: "london-newyork", name: "London-New York", sessions: ["london", "newyork"], startUtc: 13, endUtc: 17, color: "#db2777" },
];

export type OverlapId = "sydney-tokyo" | "london-newyork";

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
 * `enabledSessions` (optional): sessions the user has manually enabled.
 *   - `undefined` → all four sessions enabled (backward-compat default)
 *   - `[]` → NO sessions enabled (user wants overlap-only trading)
 *   - non-empty → only those sessions enabled
 *
 * `enabledOverlaps` (optional): same semantics for overlap windows.
 *
 * Trading is allowed when at least one of these is currently active:
 *   - a user-enabled session within its UTC window, OR
 *   - a user-enabled overlap within its UTC window.
 *
 * This means a user can enable ONLY the "London-New York" overlap to restrict
 * trading to the 13:00-17:00 UTC high-liquidity window, without enabling the
 * individual London or New York sessions.
 */
export function getSessionState(
  nowUtc: Date = new Date(),
  enabledSessions?: string[],
  enabledOverlaps?: string[]
): SessionState {
  const utcHour =
    nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60 + nowUtc.getUTCSeconds() / 3600;
  const weekend = isWeekendUtc(nowUtc);

  // undefined => all enabled (backward-compat). [] => none. non-empty => only those.
  const allIds = SESSIONS.map((s) => s.id);
  const allOverlapIds = OVERLAPS.map((o) => o.id);
  const enabledSessionSet = new Set(
    enabledSessions === undefined ? allIds : enabledSessions
  );
  const enabledOverlapSet = new Set(
    enabledOverlaps === undefined ? allOverlapIds : enabledOverlaps
  );

  const activeSessions = SESSIONS.filter((s) => sessionActiveAt(s, utcHour));
  const activeEnabledSessions = activeSessions.filter((s) => enabledSessionSet.has(s.id));

  const activeOverlaps = OVERLAPS.filter((o) => overlapActiveAt(o.startUtc, o.endUtc, utcHour));
  const activeEnabledOverlaps = activeOverlaps.filter((o) => enabledOverlapSet.has(o.id));

  let tradingAllowed = true;
  let blockReason: string | null = null;

  if (weekend) {
    tradingAllowed = false;
    blockReason = "Weekend (Sat/Sun UTC) - market closed";
  } else if (activeEnabledSessions.length === 0 && activeEnabledOverlaps.length === 0) {
    tradingAllowed = false;
    // Build a helpful reason listing what is open in the market right now.
    const openBits: string[] = [];
    if (activeSessions.length > 0) {
      openBits.push(`session(s) ${activeSessions.map((s) => s.name).join(", ")}`);
    }
    if (activeOverlaps.length > 0) {
      openBits.push(`overlap(s) ${activeOverlaps.map((o) => o.name).join(", ")}`);
    }
    if (openBits.length > 0) {
      blockReason = `Active ${openBits.join(" and ")} are disabled in Settings. Enable one of them to trade.`;
    } else {
      blockReason = "Outside active trading session";
    }
  }

  // Find next opening among enabled sessions OR enabled overlaps.
  let nextSession: SessionState["nextSession"] = null;
  if (activeEnabledSessions.length === 0 && activeEnabledOverlaps.length === 0 && !weekend) {
    type Cand = { name: string; at: Date };
    const candidates: Cand[] = [];

    for (const s of SESSIONS) {
      if (!enabledSessionSet.has(s.id)) continue;
      const at = nextOccurrence(s.startUtc, nowUtc);
      // If the session is currently open in the market but disabled, skip to next day.
      if (sessionActiveAt(s, utcHour)) at.setUTCDate(at.getUTCDate() + 1);
      candidates.push({ name: s.name, at });
    }
    for (const o of OVERLAPS) {
      if (!enabledOverlapSet.has(o.id)) continue;
      const at = nextOccurrence(o.startUtc, nowUtc);
      if (overlapActiveAt(o.startUtc, o.endUtc, utcHour)) at.setUTCDate(at.getUTCDate() + 1);
      candidates.push({ name: `${o.name} overlap`, at });
    }

    candidates.sort((a, b) => a.at.getTime() - b.at.getTime());
    if (candidates.length) nextSession = { name: candidates[0].name, opensAtUtc: candidates[0].at };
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
    overlaps: activeOverlaps,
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
