import { describe, expect, it } from "vitest";
import { getSessionState, SESSIONS } from "@/lib/sessions";

// Helper to build a UTC Date at a specific weekday + hour:minute.
// day: 0=Sun, 1=Mon, 2=Tue, ... 6=Sat
function utcDate(day: number, hour: number, minute = 0): Date {
  // Use a known Monday as the base (2024-01-01 was a Monday).
  const base = new Date(Date.UTC(2024, 0, 1, 0, 0, 0)); // Mon 2024-01-01 00:00 UTC
  const curDay = base.getUTCDay(); // 1
  let add = day - curDay;
  if (add < 0) add += 7;
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + add);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}

describe("getSessionState - weekend handling", () => {
  it("Saturday 10:00 UTC -> weekend, blocked", () => {
    const st = getSessionState(utcDate(6, 10));
    expect(st.isWeekend).toBe(true);
    expect(st.tradingAllowed).toBe(false);
    expect(st.blockReason).toMatch(/Weekend/);
  });

  it("Sunday 22:30 UTC -> weekend (even though Sydney opens 22:00), blocked", () => {
    const st = getSessionState(utcDate(0, 22, 30));
    expect(st.isWeekend).toBe(true);
    expect(st.tradingAllowed).toBe(false);
    expect(st.blockReason).toMatch(/Weekend/);
  });
});

describe("getSessionState - weekday trading windows", () => {
  it("Monday 10:00 UTC -> London active, trading allowed", () => {
    const st = getSessionState(utcDate(1, 10));
    expect(st.isWeekend).toBe(false);
    expect(st.tradingAllowed).toBe(true);
    const ids = st.activeSessions.map((s) => s.id);
    expect(ids).toContain("london");
  });

  it("Monday 04:00 UTC -> Tokyo + Sydney active, trading allowed", () => {
    const st = getSessionState(utcDate(1, 4));
    expect(st.isWeekend).toBe(false);
    expect(st.tradingAllowed).toBe(true);
    const ids = st.activeSessions.map((s) => s.id);
    expect(ids).toContain("tokyo");
    expect(ids).toContain("sydney");
  });

  it("Wednesday 07:30 UTC -> Tokyo active, trading allowed", () => {
    const st = getSessionState(utcDate(3, 7, 30));
    expect(st.isWeekend).toBe(false);
    expect(st.tradingAllowed).toBe(true);
    const ids = st.activeSessions.map((s) => s.id);
    expect(ids).toContain("tokyo");
  });

  it("Sydney wrap (startUtc=22 endUtc=7): Monday 23:00 UTC -> Sydney active", () => {
    const st = getSessionState(utcDate(1, 23));
    const ids = st.activeSessions.map((s) => s.id);
    expect(ids).toContain("sydney");
  });

  it("London-New York overlap 14:00 UTC -> both active", () => {
    const st = getSessionState(utcDate(2, 14));
    const ids = st.activeSessions.map((s) => s.id);
    expect(ids).toContain("london");
    expect(ids).toContain("newyork");
    const ovIds = st.overlaps.map((o) => o.id);
    expect(ovIds).toContain("london-newyork");
  });
});

describe("getSessionState - manual session toggles", () => {
  it("enabledSessions=['london'] only, at 10:00 UTC -> allowed", () => {
    const st = getSessionState(utcDate(1, 10), ["london"], []);
    expect(st.tradingAllowed).toBe(true);
  });

  it("enabledSessions=['london'] only, at 04:00 UTC -> blocked (Tokyo/Sydney disabled)", () => {
    const st = getSessionState(utcDate(1, 4), ["london"], []);
    expect(st.tradingAllowed).toBe(false);
    expect(st.blockReason).toMatch(/disabled in Settings/);
  });

  it("enabledSessions=[], enabledOverlaps=['london-newyork'], at 14:00 UTC (overlap active) -> allowed", () => {
    const st = getSessionState(utcDate(2, 14), [], ["london-newyork"]);
    expect(st.tradingAllowed).toBe(true);
  });

  it("enabledSessions=[], enabledOverlaps=['london-newyork'], at 10:00 UTC (overlap not active) -> blocked", () => {
    const st = getSessionState(utcDate(2, 10), [], ["london-newyork"]);
    expect(st.tradingAllowed).toBe(false);
  });

  it("enabledSessions=[], enabledOverlaps=[] -> always blocked (weekday, market open)", () => {
    const st = getSessionState(utcDate(1, 10), [], []);
    expect(st.tradingAllowed).toBe(false);
  });

  it("undefined enabledSessions/enabledOverlaps -> all enabled (backward compat)", () => {
    const st = getSessionState(utcDate(1, 10));
    expect(st.tradingAllowed).toBe(true);
  });
});

describe("getSessionState - nextSession pointer", () => {
  it("on weekend, points to next Monday 00:00 UTC (Tokyo weekly open)", () => {
    const st = getSessionState(utcDate(6, 10));
    expect(st.nextSession).not.toBeNull();
    expect(st.nextSession!.name).toMatch(/Tokyo/);
    expect(st.nextSession!.opensAtUtc.getUTCDay()).toBe(1); // Monday
    expect(st.nextSession!.opensAtUtc.getUTCHours()).toBe(0);
  });

  it("on weekday with no enabled session active, points to next enabled session open", () => {
    const st = getSessionState(utcDate(1, 4), ["london"], []);
    expect(st.nextSession).not.toBeNull();
    expect(st.nextSession!.name).toMatch(/London/);
  });
});

describe("SESSIONS constant", () => {
  it("defines exactly 4 sessions", () => {
    expect(SESSIONS).toHaveLength(4);
  });
  it("contains sydney, tokyo, london, newyork", () => {
    const ids = SESSIONS.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["sydney", "tokyo", "london", "newyork"]));
  });
});
