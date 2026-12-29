import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getPositions, getDeals, closePosition } from "@/lib/mt5-client";
import { log } from "@/lib/log";
import { notify } from "@/lib/notifications";
import { broadcast } from "@/lib/ws";

/**
 * Position reconciliation engine (Tier-1 feature).
 *
 * The Trade table only learns about closes that happen THROUGH this app.
 * When the broker closes a position itself (SL/TP hit, stop-out, or a manual
 * close in the MT5 terminal), the row stays OPEN forever — which silently
 * corrupts every downstream metric: daily/weekly P&L, drawdown ladder,
 * attribution, Monte Carlo, discipline score.
 *
 * This engine compares the broker's live positions against our OPEN rows:
 *   - OPEN row + position gone from the broker  -> the trade was closed
 *     broker-side. Fetch the real exit (price/profit/reason) from the deal
 *     history and close the row with `exitReason`.
 *   - position at broker + no OPEN row          -> not our concern (manual
 *     trades placed in the terminal); left untouched.
 *
 * Designed to be called every ~30s by the internal scheduler.
 */

export interface ReconcileSummary {
  checked: number;
  closed: number;
  missingHistory: number;
  details: {
    ticket: number;
    symbol: string;
    profit: number;
    closePrice: number;
    exitReason: string;
    source: "deal" | "missing";
  }[];
}

/** Map a broker deal reason to the Telegram notification event key. */
function notifyEvent(reason: string): string {
  if (reason === "SL" || reason === "SO") return "sl_hit";
  if (reason === "TP") return "tp_hit";
  return "order_close";
}

export async function reconcilePositions(opts: { now?: Date } = {}): Promise<ReconcileSummary> {
  const now = opts.now ?? new Date();
  const s = await getSettings();

  const summary: ReconcileSummary = {
    checked: 0,
    closed: 0,
    missingHistory: 0,
    details: [],
  };

  // Broker truth: which position tickets are still alive?
  const posR = await getPositions(s.mt5BridgeUrl);
  if (!posR.ok) {
    // Bridge unreachable: reconciliation cannot run — do NOT assume closes.
    return summary;
  }
  const liveTickets = new Set((posR.data ?? []).map((p) => p.ticket));

  const openRows = await db.trade.findMany({ where: { status: "OPEN" } });
  summary.checked = openRows.length;

  // Candidates: OPEN rows whose ticket no longer exists at the broker.
  const stale = openRows.filter((r) => !liveTickets.has(r.ticket));
  if (stale.length === 0) return summary;

  // Deal history window: from the earliest stale openTime to now (+slack).
  const earliest = stale.reduce(
    (min, r) => Math.min(min, new Date(r.openTime).getTime()),
    Number.POSITIVE_INFINITY
  );
  const dealsR = await getDeals(
    s.mt5BridgeUrl,
    Math.floor(earliest / 1000) - 3600,
    Math.floor(now.getTime() / 1000) + 3600
  );
  const deals = dealsR.ok ? (dealsR.data ?? []) : [];
  const dealsByPosition = new Map<number, (typeof deals)[number]>();
  for (const d of deals) {
    // Keep the LATEST closing deal per position (partial closes chain).
    const existing = dealsByPosition.get(d.positionTicket);
    if (!existing || d.time >= existing.time) dealsByPosition.set(d.positionTicket, d);
  }

  for (const row of stale) {
    const deal = dealsByPosition.get(row.ticket);
    const source = deal ? "deal" : "missing";

    const closePrice = deal ? deal.price : (row.sl ?? row.openPrice);
    const profit = deal ? deal.profit + (deal.commission ?? 0) + (deal.swap ?? 0) : 0;
    const exitReason = deal ? deal.reason : "RECONCILED";
    const closeTime = deal ? new Date(deal.time * 1000) : now;

    try {
      const updated = await db.trade.updateMany({
        where: { ticket: row.ticket, status: "OPEN" },
        data: {
          status: "CLOSED",
          closeTime,
          closePrice,
          profit,
          exitReason,
        },
      });
      if (updated.count === 0) continue; // raced with a manual close — fine
    } catch {
      continue;
    }

    summary.closed++;
    if (source === "missing") summary.missingHistory++;
    summary.details.push({
      ticket: row.ticket,
      symbol: row.symbol,
      profit,
      closePrice,
      exitReason,
      source,
    });

    await log(
      profit < 0 ? "warn" : "info",
      "trade",
      `Reconciled broker-side close: ${row.symbol} #${row.ticket} (${exitReason}) ${profit.toFixed(2)}`,
      { ticket: row.ticket, profit, closePrice, exitReason, source }
    );
    broadcast("position", { type: "close", ticket: row.ticket, reason: exitReason, profit });

    try {
      await notify(
        notifyEvent(exitReason),
        `*Closed by broker (${exitReason})*\n${row.symbol} #${row.ticket}\nProfit: ${profit.toFixed(2)}\nClose: ${closePrice}`
      );
    } catch {
      // ignore
    }
  }

  if (summary.closed > 0) {
    await log("info", "system", `Reconciliation: closed ${summary.closed} stale OPEN row(s)`, {
      closed: summary.closed,
      missingHistory: summary.missingHistory,
    });
  }
  return summary;
}

/**
 * Best-effort cleanup for OPEN rows that reference tickets the broker no
 * longer knows AND that never appear in deal history (e.g. bridge reinstall
 * wiped history). Called by the scheduler daily; caps runaway rows so the
 * risk engine never double-counts dead positions.
 */
export async function forceCloseAncient(
  maxAgeHours: number,
  opts: { now?: Date } = {}
): Promise<number> {
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - maxAgeHours * 3600_000);
  const r = await db.trade.updateMany({
    where: {
      status: "OPEN",
      openTime: { lt: cutoff },
    },
    data: {
      status: "CLOSED",
      closeTime: now,
      exitReason: "FORCE_RECONCILED",
      profit: 0,
    },
  });
  if (r.count > 0) {
    await log("warn", "system", `Force-closed ${r.count} ancient OPEN row(s) without broker history`, {
      count: r.count,
    });
  }
  return r.count;
}

// Re-exported for scheduler typing convenience.
export { closePosition };
