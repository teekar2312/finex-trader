import { db } from "@/lib/db";
import { closeAll, MAGIC_NUMBER } from "@/lib/mt5-client";
import { getSettings } from "@/lib/settings";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import type { KillSwitchState } from "@/types";

function toState(row: {
  active: boolean;
  reason: string | null;
  activatedAt: Date | null;
  activatedBy: string | null;
}): KillSwitchState {
  return {
    active: row.active,
    reason: row.reason,
    activatedAt: row.activatedAt ? row.activatedAt.toISOString() : null,
    activatedBy: row.activatedBy,
  };
}

/** Read the kill-switch row (id=1, singleton). */
export async function getKillSwitchState(): Promise<KillSwitchState> {
  const row = await db.killSwitch.upsert({
    where: { id: 1 },
    create: { id: 1, active: false },
    update: {},
  });
  return toState(row);
}

/** True when the kill switch is active (trading must be blocked). */
export async function isKillSwitchActive(): Promise<boolean> {
  try {
    const st = await getKillSwitchState();
    return st.active;
  } catch {
    return false;
  }
}

/**
 * Activate the kill switch and immediately flatten all positions managed by
 * this bot (magic = MAGIC_NUMBER). Safe to call repeatedly.
 */
export async function activateKillSwitch(reason: string, by?: string): Promise<KillSwitchState> {
  const s = await getSettings();
  // Flatten everything first — best-effort, must not throw.
  try {
    const r = await closeAll(s.mt5BridgeUrl, MAGIC_NUMBER);
    await log(
      "error",
      "risk",
      `KILL SWITCH activated: ${reason}. Flattened ${r.data?.closed ?? 0} positions.`,
      { reason, by, closed: r.data?.closed ?? 0, error: r.error }
    );
  } catch (e) {
    await log("error", "risk", `KILL SWITCH activate failed to flatten: ${String(e)}`, { reason, by });
  }
  const row = await db.killSwitch.upsert({
    where: { id: 1 },
    create: { id: 1, active: true, reason, activatedBy: by ?? null, activatedAt: new Date() },
    update: { active: true, reason, activatedBy: by ?? null, activatedAt: new Date() },
  });
  broadcast("kill-switch", { active: true, reason, by });
  return toState(row);
}

/** Deactivate the kill switch. Does NOT re-open positions. */
export async function deactivateKillSwitch(): Promise<KillSwitchState> {
  const row = await db.killSwitch.upsert({
    where: { id: 1 },
    create: { id: 1, active: false, reason: null, activatedBy: null, activatedAt: null },
    update: { active: false, reason: null, activatedBy: null, activatedAt: null },
  });
  await log("info", "risk", "Kill switch deactivated", {});
  broadcast("kill-switch", { active: false });
  return toState(row);
}
