import { describe, expect, it, beforeEach } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as sessionCurrentGet } from "@/app/api/session/current/route";
import { GET as sessionAllGet } from "@/app/api/session/all/route";
import { GET as killSwitchGet } from "@/app/api/kill-switch/route";
import { GET as settingsGet } from "@/app/api/settings/route";
import { dbMock } from "../setup";

function makeReq(url: string, init: RequestInit = {}): Request {
  return new Request(url, { method: "GET", ...init });
}

beforeEach(() => {
  // Reset all db collections before each integration test.
  for (const k of Object.keys(dbMock) as (keyof typeof dbMock)[]) {
    (dbMock[k] as any)._reset();
  }
});

describe("GET /api/health", () => {
  it("returns 200 with comprehensive health shape", async () => {
    const res = await healthGet(makeReq("http://localhost/api/health"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.app).toBe("finex-trader");
    expect(json.status).toBeDefined();
    expect(["ok", "degraded", "down"]).toContain(json.status);
    expect(json.timestamp).toBeDefined();
    expect(json.uptimeSec).toBeDefined();
    expect(json.version).toBeDefined();
    expect(json.components).toBeDefined();
    expect(json.components.app).toBeDefined();
    expect(json.components.bridge).toBeDefined();
    expect(json.components.db).toBeDefined();
    expect(json.components.disk).toBeDefined();
    // Legacy backward-compat fields (kept so older monitors keep working)
    expect(json.realAccount).toBe(true);
    expect(json.broker).toBe("FINEX Indonesia");
    expect(json.time).toBeDefined();
  });

  it("returns a valid ISO timestamp", async () => {
    const res = await healthGet(makeReq("http://localhost/api/health"));
    const json = await res.json();
    expect(() => new Date(json.timestamp)).not.toThrow();
    expect(new Date(json.timestamp).toString()).not.toBe("Invalid Date");
  });
});

describe("GET /api/session/current", () => {
  it("returns 200 with tradingAllowed field", async () => {
    const res = await sessionCurrentGet(makeReq("http://localhost/api/session/current"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty("tradingAllowed");
    expect(typeof json.tradingAllowed).toBe("boolean");
  });

  it("includes utcHour, isWeekend, activeSessions", async () => {
    const res = await sessionCurrentGet(makeReq("http://localhost/api/session/current"));
    const json = await res.json();
    expect(json).toHaveProperty("utcHour");
    expect(json).toHaveProperty("isWeekend");
    expect(json).toHaveProperty("activeSessions");
    expect(Array.isArray(json.activeSessions)).toBe(true);
  });

  it("includes enabledSessions and enabledOverlaps from settings", async () => {
    const res = await sessionCurrentGet(makeReq("http://localhost/api/session/current"));
    const json = await res.json();
    expect(json).toHaveProperty("enabledSessions");
    expect(json).toHaveProperty("enabledOverlaps");
    expect(Array.isArray(json.enabledSessions)).toBe(true);
    expect(Array.isArray(json.enabledOverlaps)).toBe(true);
  });

  it("includes activeEnabledSessions and activeEnabledOverlaps arrays", async () => {
    const res = await sessionCurrentGet(makeReq("http://localhost/api/session/current"));
    const json = await res.json();
    expect(Array.isArray(json.activeEnabledSessions)).toBe(true);
    expect(Array.isArray(json.activeEnabledOverlaps)).toBe(true);
  });
});

describe("GET /api/session/all", () => {
  it("returns 200 with sessions array", async () => {
    const res = await sessionAllGet(makeReq("http://localhost/api/session/all"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty("sessions");
    expect(Array.isArray(json.sessions)).toBe(true);
    expect(json.sessions.length).toBe(4); // sydney, tokyo, london, newyork
  });

  it("includes overlaps array (2 overlaps)", async () => {
    const res = await sessionAllGet(makeReq("http://localhost/api/session/all"));
    const json = await res.json();
    expect(json).toHaveProperty("overlaps");
    expect(Array.isArray(json.overlaps)).toBe(true);
    expect(json.overlaps.length).toBe(2); // sydney-tokyo, london-newyork
  });

  it("includes bands and overlapBands for UI rendering", async () => {
    const res = await sessionAllGet(makeReq("http://localhost/api/session/all"));
    const json = await res.json();
    expect(json).toHaveProperty("bands");
    expect(json).toHaveProperty("overlapBands");
    expect(Array.isArray(json.bands)).toBe(true);
    expect(Array.isArray(json.overlapBands)).toBe(true);
  });

  it("includes tradingAllowed and blockReason", async () => {
    const res = await sessionAllGet(makeReq("http://localhost/api/session/all"));
    const json = await res.json();
    expect(json).toHaveProperty("tradingAllowed");
    expect(typeof json.tradingAllowed).toBe("boolean");
    // blockReason is null when allowed, string when blocked
    expect("blockReason" in json).toBe(true);
  });
});

describe("GET /api/kill-switch", () => {
  it("returns 200 with active field", async () => {
    const res = await killSwitchGet(makeReq("http://localhost/api/kill-switch"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty("active");
    expect(typeof json.active).toBe("boolean");
  });

  it("defaults to active=false when no row exists", async () => {
    const res = await killSwitchGet(makeReq("http://localhost/api/kill-switch"));
    const json = await res.json();
    expect(json.active).toBe(false);
    expect(json.reason).toBeNull();
    expect(json.activatedAt).toBeNull();
    expect(json.activatedBy).toBeNull();
  });

  it("reflects the stored kill switch state", async () => {
    (dbMock.killSwitch as any)._seed({
      id: 1,
      active: true,
      reason: "manual test",
      activatedAt: new Date("2024-01-01T00:00:00Z"),
      activatedBy: "tester",
    });
    const res = await killSwitchGet(makeReq("http://localhost/api/kill-switch"));
    const json = await res.json();
    expect(json.active).toBe(true);
    expect(json.reason).toBe("manual test");
    expect(json.activatedAt).toBe("2024-01-01T00:00:00.000Z");
    expect(json.activatedBy).toBe("tester");
  });
});

describe("GET /api/settings", () => {
  it("returns 200 with the settings object", async () => {
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty("mt5BridgeUrl");
    expect(json).toHaveProperty("risk");
    expect(json).toHaveProperty("pairs");
    expect(json).toHaveProperty("strategies");
    expect(json).toHaveProperty("session");
  });

  it("masks secrets (mt5Password starts with bullets, never exposes plaintext)", async () => {
    // Seed a real password into the Setting table to verify masking.
    // Use the real encrypt() to mimic what saveSettings would have stored.
    const { encrypt } = await import("@/lib/crypto");
    (dbMock.setting as any)._seed({
      key: "mt5_password",
      value: encrypt("super-secret-pwd"),
      encrypted: true,
    });
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    const json = await res.json();
    expect(json.mt5Password).not.toBe("super-secret-pwd");
    // Masked value should start with the bullet char OR be empty (when no secret set)
    expect(json.mt5Password === "" || json.mt5Password.startsWith("••••")).toBe(true);
  });

  it("returns empty string for secrets that have not been configured", async () => {
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    const json = await res.json();
    // No groq key set -> empty string
    expect(json.groqApiKey).toBe("");
    expect(json.tiingoToken).toBe("");
  });

  it("returns the 4 default pairs when none configured", async () => {
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    const json = await res.json();
    expect(json.pairs.length).toBe(4);
    const symbols = json.pairs.map((p: any) => p.symbol).sort();
    expect(symbols).toEqual(["EURUSD", "GBPUSD", "USDJPY", "XAUUSD"]);
  });

  it("returns the 4 default strategies when none configured", async () => {
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    const json = await res.json();
    expect(json.strategies.length).toBe(4);
  });

  it("returns a valid risk config object", async () => {
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    const json = await res.json();
    expect(json.risk).toHaveProperty("riskPercent");
    expect(json.risk).toHaveProperty("dailyStopPct");
    expect(json.risk).toHaveProperty("weeklyStopPct");
    expect(json.risk).toHaveProperty("maxLeverage");
    expect(json.risk).toHaveProperty("maxAggregateRiskPct");
    expect(typeof json.risk.riskPercent).toBe("number");
  });

  it("returns a session config with enabledSessions + enabledOverlaps", async () => {
    const res = await settingsGet(makeReq("http://localhost/api/settings"));
    const json = await res.json();
    expect(json.session).toHaveProperty("enabledSessions");
    expect(json.session).toHaveProperty("enabledOverlaps");
    expect(Array.isArray(json.session.enabledSessions)).toBe(true);
  });
});
