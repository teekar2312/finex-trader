import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  getKillSwitchState,
  isKillSwitchActive,
  activateKillSwitch,
  deactivateKillSwitch,
} from "@/lib/kill-switch";
import { dbMock } from "../setup";

// Use vi.hoisted so the mock fn is available when the hoisted vi.mock factory runs.
const { closeAllMock } = vi.hoisted(() => ({ closeAllMock: vi.fn() }));

// Mock the MT5 bridge client so activateKillSwitch doesn't make real HTTP calls.
vi.mock("@/lib/mt5-client", () => ({
  closeAll: closeAllMock,
  MAGIC_NUMBER: 88421,
}));

// Mock getSettings so we don't depend on the full settings loader (which is
// tested separately). Return a minimal shape that activateKillSwitch needs.
vi.mock("@/lib/settings", () => ({
  getSettings: vi.fn().mockResolvedValue({
    mt5BridgeUrl: "http://localhost:8787",
    mt5Login: "123",
    mt5Password: "",
    mt5Server: "Finex",
    mt5Path: "",
    groqApiKey: "",
    groqDefaultModel: "",
    ollamaUrl: "",
    ollamaDefaultModel: "",
    tiingoToken: "",
    tradingMode: "manual",
    displayMode: "compact",
    risk: {},
    pairs: [],
    strategies: [],
    session: {
      autoCloseAtSessionEnd: false,
      weekendBlock: true,
      enabledSessions: [],
      enabledOverlaps: [],
    },
  }),
}));

beforeEach(() => {
  (dbMock.killSwitch as any)._reset();
  closeAllMock.mockReset();
  closeAllMock.mockResolvedValue({ ok: true, reachable: true, data: { closed: 0 } });
});

describe("getKillSwitchState", () => {
  it("creates the singleton row with active=false when none exists", async () => {
    const st = await getKillSwitchState();
    expect(st.active).toBe(false);
    // reason/activatedAt/activatedBy are unset (null or undefined depending on the mock layer).
    expect(st.reason).toBeFalsy();
    expect(st.activatedAt).toBeNull();
    expect(st.activatedBy).toBeFalsy();
  });

  it("returns the stored state when row exists", async () => {
    (dbMock.killSwitch as any)._seed({
      id: 1,
      active: true,
      reason: "manual",
      activatedAt: new Date("2024-01-01T00:00:00Z"),
      activatedBy: "admin",
    });
    const st = await getKillSwitchState();
    expect(st.active).toBe(true);
    expect(st.reason).toBe("manual");
    expect(st.activatedAt).toBe("2024-01-01T00:00:00.000Z");
    expect(st.activatedBy).toBe("admin");
  });
});

describe("isKillSwitchActive", () => {
  it("returns false when no kill switch row exists (default inactive)", async () => {
    expect(await isKillSwitchActive()).toBe(false);
  });

  it("returns false when active=false", async () => {
    (dbMock.killSwitch as any)._seed({ id: 1, active: false });
    expect(await isKillSwitchActive()).toBe(false);
  });

  it("returns true when active=true", async () => {
    (dbMock.killSwitch as any)._seed({ id: 1, active: true, reason: "test" });
    expect(await isKillSwitchActive()).toBe(true);
  });

  it("returns false on DB error (fail-open so trading isn't accidentally blocked by infra)", async () => {
    const original = dbMock.killSwitch.upsert;
    (dbMock.killSwitch as any).upsert = async () => {
      throw new Error("db unavailable");
    };
    expect(await isKillSwitchActive()).toBe(false);
    (dbMock.killSwitch as any).upsert = original;
  });
});

describe("activateKillSwitch", () => {
  it("sets active=true with reason and by", async () => {
    const st = await activateKillSwitch("manual drawdown limit hit", "trader-1");
    expect(st.active).toBe(true);
    expect(st.reason).toBe("manual drawdown limit hit");
    expect(st.activatedBy).toBe("trader-1");
    expect(st.activatedAt).not.toBeNull();
  });

  it("calls closeAll to flatten positions", async () => {
    await activateKillSwitch("test");
    expect(closeAllMock).toHaveBeenCalledTimes(1);
    // closeAll is called with (bridgeUrl, MAGIC_NUMBER)
    expect(closeAllMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Number)
    );
  });

  it("still activates even if closeAll throws (best-effort flatten)", async () => {
    closeAllMock.mockRejectedValueOnce(new Error("bridge unreachable"));
    const st = await activateKillSwitch("test");
    expect(st.active).toBe(true);
    expect(closeAllMock).toHaveBeenCalled();
  });

  it("overwrites a previous activation when called again", async () => {
    await activateKillSwitch("first reason", "user-a");
    await activateKillSwitch("second reason", "user-b");
    const st = await getKillSwitchState();
    expect(st.active).toBe(true);
    expect(st.reason).toBe("second reason");
    expect(st.activatedBy).toBe("user-b");
  });
});

describe("deactivateKillSwitch", () => {
  it("sets active=false and clears reason/by/at", async () => {
    (dbMock.killSwitch as any)._seed({
      id: 1,
      active: true,
      reason: "old",
      activatedAt: new Date(),
      activatedBy: "user",
    });
    const st = await deactivateKillSwitch();
    expect(st.active).toBe(false);
    expect(st.reason).toBeNull();
    expect(st.activatedAt).toBeNull();
    expect(st.activatedBy).toBeNull();
  });

  it("does NOT call closeAll (deactivate doesn't flatten)", async () => {
    await deactivateKillSwitch();
    expect(closeAllMock).not.toHaveBeenCalled();
  });

  it("is safe to call when no row exists yet", async () => {
    const st = await deactivateKillSwitch();
    expect(st.active).toBe(false);
  });
});

describe("kill switch toggle cycle", () => {
  it("activate then deactivate returns to inactive state", async () => {
    expect(await isKillSwitchActive()).toBe(false);
    await activateKillSwitch("emergency");
    expect(await isKillSwitchActive()).toBe(true);
    await deactivateKillSwitch();
    expect(await isKillSwitchActive()).toBe(false);
  });
});
