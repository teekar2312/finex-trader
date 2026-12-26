import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getSessionState } from "@/lib/sessions";
import { getAccount, getPositions, closeAll, closePosition, MAGIC_NUMBER } from "@/lib/mt5-client";
import { computeRiskStatus } from "@/lib/risk";
import { log } from "@/lib/log";
import { notify } from "@/lib/notifications";
import type { Mt5Position } from "@/types";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint - call every minute.
 * - If session has just ended (no active session) and autoCloseAtSessionEnd is on => close all.
 * - If daily stop hit and positions are open => flatten all.
 * - Weekend gap protection: flatten everything after the Friday UTC cutoff.
 * - Max holding time: close positions held longer than maxHoldMinutes.
 */

/** True when we are past the Friday flatten cutoff (default 21:30 UTC). */
export function pastWeekendFlatCutoff(now: Date, cutoffHourUtc: number): boolean {
  const day = now.getUTCDay(); // 5 = Friday
  if (day !== 5) return false;
  const hour = now.getUTCHours() + now.getUTCMinutes() / 60;
  return hour >= cutoffHourUtc;
}

/** Positions older than maxHoldMinutes (minutes). */
export function overheldPositions(positions: Mt5Position[], maxHoldMinutes: number, now = new Date()): Mt5Position[] {
  if (maxHoldMinutes <= 0) return [];
  const cutoff = now.getTime() - maxHoldMinutes * 60_000;
  return positions.filter((p) => new Date(p.openTime).getTime() <= cutoff);
}

export async function POST() {
  const s = await getSettings();
  const session = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
  const actions: string[] = [];

  const acctR = await getAccount(s.mt5BridgeUrl);
  const posR = await getPositions(s.mt5BridgeUrl);
  const account = acctR.ok ? acctR.data : null;
  const positions = posR.ok ? (posR.data ?? []) : [];

  if (positions.length === 0) {
    return NextResponse.json({ ok: true, actions: ["no-open-positions"], tradingAllowed: session.tradingAllowed });
  }

  // daily stop flattening
  if (account) {
    const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);
    if (risk.dailyBlocked) {
      const r = await closeAll(s.mt5BridgeUrl, MAGIC_NUMBER);
      actions.push(`daily-stop-flatten: closed ${r.data?.closed ?? 0}`);
      await log("warn", "risk", "Auto-close: daily stop hit, flattened all positions", { pnl: risk.dailyPnlPct });
      try {
        await notify("daily_stop", `*DAILY STOP HIT*\nDaily P&L: ${risk.dailyPnlPct.toFixed(2)}%\nClosed ${r.data?.closed ?? 0} positions.`);
      } catch {
        // ignore
      }
      return NextResponse.json({ ok: true, actions, tradingAllowed: false });
    }
  }

  // Weekend gap protection: flatten after the Friday cutoff so no position
  // rides the Sunday/Monday open gap.
  if (s.risk.weekendFlatEnabled !== false) {
    const cutoff = s.risk.weekendFlatHourUtc ?? 21.5;
    if (pastWeekendFlatCutoff(new Date(), cutoff)) {
      const r = await closeAll(s.mt5BridgeUrl, MAGIC_NUMBER);
      actions.push(`weekend-gap-flatten: closed ${r.data?.closed ?? 0} (Friday cutoff ${cutoff} UTC)`);
      await log("warn", "risk", "Weekend gap protection: flattened all positions before market close", { closed: r.data?.closed ?? 0 });
      try {
        await notify("daily_stop", `*WEEKEND GAP PROTECTION*\nAll positions closed before the weekend (Friday ${cutoff} UTC cutoff).\nClosed: ${r.data?.closed ?? 0}`);
      } catch {
        // ignore
      }
      return NextResponse.json({ ok: true, actions, tradingAllowed: false });
    }
  }

  // Max holding time: a scalp that runs long is an unplanned swing trade.
  const maxHold = s.risk.maxHoldMinutes ?? 60;
  const overheld = overheldPositions(positions, maxHold);
  if (overheld.length > 0) {
    let closed = 0;
    for (const p of overheld) {
      const r = await closePosition(s.mt5BridgeUrl, p.ticket);
      if (r.ok) closed++;
    }
    actions.push(`max-hold-close: closed ${closed}/${overheld.length} (held > ${maxHold} min)`);
    await log("warn", "risk", "Max holding time exceeded: positions auto-closed", {
      maxHoldMinutes: maxHold,
      closed,
      tickets: overheld.map((p) => p.ticket),
    });
    try {
      await notify("daily_stop", `*MAX HOLD TIME*\n${closed} position(s) held longer than ${maxHold} min were auto-closed.`);
    } catch {
      // ignore
    }
    return NextResponse.json({ ok: true, actions, tradingAllowed: session.tradingAllowed });
  }

  // session-end auto close
  if (s.session.autoCloseAtSessionEnd && !session.tradingAllowed) {
    const r = await closeAll(s.mt5BridgeUrl, MAGIC_NUMBER);
    actions.push(`session-end-flatten: closed ${r.data?.closed ?? 0} (reason: ${session.blockReason})`);
    await log("info", "session", "Auto-close at session end", { reason: session.blockReason, closed: r.data?.closed ?? 0 });
    return NextResponse.json({ ok: true, actions, tradingAllowed: false });
  }

  return NextResponse.json({ ok: true, actions, tradingAllowed: session.tradingAllowed, openPositions: positions.length });
}

export async function GET() {
  return POST();
}
