import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getSessionState } from "@/lib/sessions";
import { getAccount, getPositions, closeAll, MAGIC_NUMBER } from "@/lib/mt5-client";
import { computeRiskStatus } from "@/lib/risk";
import { log } from "@/lib/log";
import { notify } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint - call every minute.
 * - If session has just ended (no active session) and autoCloseAtSessionEnd is on => close all.
 * - If daily stop hit and positions are open => flatten all.
 */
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
