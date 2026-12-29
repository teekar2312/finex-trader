import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getSessionState } from "@/lib/sessions";
import { getAccount, getPositions, closeAll, closePosition, modifyPosition, MAGIC_NUMBER } from "@/lib/mt5-client";
import { computeRiskStatus } from "@/lib/risk";
import { nextHighImpactEvent, newsRelevantCurrencies } from "@/lib/news-blackout";
import { activateKillSwitch, isKillSwitchActive } from "@/lib/kill-switch";
import { pushBreakEvenConfig } from "@/lib/mt5-client";
import { pipSizeForDigits } from "@/lib/spread-guard";
import { log } from "@/lib/log";
import { notify } from "@/lib/notifications";
import type { Mt5Position } from "@/types";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint - call every minute.
 * - If session has just ended (no active session) and autoCloseAtSessionEnd is on => close all.
 * - If daily stop hit and positions are open => flatten all.
 * - Equity-based auto kill switch: live equity below day-start by equityKillPct => kill switch + flatten.
 * - Weekend gap protection: flatten everything after the Friday UTC cutoff.
 * - Max holding time: close positions held longer than maxHoldMinutes.
 * - News protection: move profitable positions to break-even shortly before high-impact news.
 * - Push auto break-even config to the bridge-side engine (kept in sync every tick).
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

  // Keep the bridge-side auto break-even engine in sync with our settings.
  if (positions.length > 0) {
    void pushBreakEvenConfig(s.mt5BridgeUrl, {
      enabled: s.risk.beEnabled !== false,
      triggerPips: s.risk.beTriggerPips ?? 10,
      offsetPips: s.risk.beOffsetPips ?? 1,
    }).catch(() => {});
  }

  if (positions.length === 0) {
    return NextResponse.json({ ok: true, actions: ["no-open-positions"], tradingAllowed: session.tradingAllowed });
  }

  // daily stop flattening
  if (account) {
    const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);

    // Equity-based auto kill switch — last line of defense, independent of
    // the trade table: compares LIVE broker equity against day-start equity.
    if (risk.equityKillTriggered && !(await isKillSwitchActive())) {
      await activateKillSwitch(`auto: equity down ${risk.equityVsStartPct.toFixed(2)}% from day start (limit -${risk.equityKillPct}%)`, "equity-kill");
      const r = await closeAll(s.mt5BridgeUrl, MAGIC_NUMBER);
      actions.push(`equity-kill: kill switch ON, closed ${r.data?.closed ?? 0}`);
      await log("error", "risk", "EQUITY KILL: live equity below day-start limit — kill switch activated, all positions flattened", {
        equityVsStartPct: risk.equityVsStartPct,
        limit: risk.equityKillPct,
        closed: r.data?.closed ?? 0,
      });
      try {
        await notify("kill_switch", `*EQUITY KILL SWITCH (AUTO)*\nEquity ${risk.equityVsStartPct.toFixed(2)}% from day start (limit -${risk.equityKillPct}%).\nAll positions flattened (${r.data?.closed ?? 0}). Trading frozen until you deactivate the kill switch.`);
      } catch {
        // ignore
      }
      return NextResponse.json({ ok: true, actions, tradingAllowed: false });
    }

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

  // News protection for OPEN positions: shortly before a high-impact release
  // affecting a position's currencies, move profitable positions to
  // break-even so a reversal spike cannot turn a winner into a loser.
  if (s.risk.newsTightenEnabled !== false) {
    const withinMin = s.risk.newsTightenBeforeMin ?? 5;
    const tightened: number[] = [];
    for (const p of positions) {
      if (p.profit <= 0) continue; // only protect winners
      const currencies = newsRelevantCurrencies(p.symbol);
      const ev = await nextHighImpactEvent(currencies, withinMin);
      if (!ev) continue;
      const pair = s.pairs.find((x) => x.symbol.toUpperCase() === p.symbol.toUpperCase());
      const pip = pipSizeForDigits(pair?.digits ?? 5);
      const offsetPips = s.risk.beOffsetPips ?? 1;
      const bePrice = p.type === "BUY" ? p.openPrice + offsetPips * pip : p.openPrice - offsetPips * pip;
      // Skip when SL is already at/beyond break-even.
      const alreadyProtected =
        p.type === "BUY" ? p.sl >= bePrice : (p.sl > 0 && p.sl <= bePrice);
      if (alreadyProtected) continue;
      const r = await modifyPosition(s.mt5BridgeUrl, { ticket: p.ticket, sl: bePrice, tp: p.tp });
      if (r.ok) {
        tightened.push(p.ticket);
        await log("info", "news", `News protection: SL moved to break-even before ${ev.country} ${ev.event}`, {
          ticket: p.ticket,
          symbol: p.symbol,
          sl: bePrice,
        });
      }
    }
    if (tightened.length > 0) {
      actions.push(`news-tighten: ${tightened.length} position(s) moved to break-even before high-impact news`);
      try {
        await notify("news_protection", `*NEWS PROTECTION*\n${tightened.length} profitable position(s) moved to break-even ahead of high-impact news.`);
      } catch {
        // ignore
      }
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
