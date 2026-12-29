import { db } from "@/lib/db";
import { correlationWarning } from "@/lib/correlation";
import type { Mt5Account, Mt5Position, OrderSide, PairConfig, RiskConfig, RiskStatus } from "@/types";

function todayUtcKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function weekStartUtcKey(d = new Date()): string {
  const day = d.getUTCDay(); // 0 Sun..6 Sat
  const diff = (day === 0 ? 6 : day - 1); // Monday start
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - diff);
  monday.setUTCHours(0, 0, 0, 0);
  return monday.toISOString().slice(0, 10);
}

/**
 * Position sizing: Lots = (Equity × Risk%) / (stop_pips × pip_value)
 * Result clamped to a positive value with sensible precision.
 */
export function positionSize(
  equity: number,
  riskPercent: number,
  stopPips: number,
  pipValuePerLot: number
): number {
  if (stopPips <= 0 || pipValuePerLot <= 0 || equity <= 0) return 0;
  const riskAmount = (equity * riskPercent) / 100;
  const lots = riskAmount / (stopPips * pipValuePerLot);
  if (lots <= 0) return 0;
  // Round to 2 decimals, min 0.01
  return Math.max(0.01, Math.round(lots * 100) / 100);
}

/** Aggregate open risk as % of equity from open positions (sum of |entry-sl|×lots×pipValue / equity). */
export function openRiskPct(positions: Mt5Position[], pairs: PairConfig[], equity: number): number {
  if (equity <= 0) return 0;
  let riskAmount = 0;
  for (const p of positions) {
    const pair = pairs.find((x) => x.symbol === p.symbol);
    const pipValue = pair?.pipValue ?? 10;
    const sl = p.sl && p.sl > 0 ? p.sl : p.openPrice;
    const stopDist = Math.abs(p.openPrice - sl);
    // convert price distance to pips using pair digits.
    // Forex majors (5-digit): 1 pip = 0.0001. JPY (3-digit): 1 pip = 0.01. Gold (2-digit): 1 pip = 0.1 (10 cents).
    const digits = pair?.digits ?? 5;
    const pipSize = digits === 3 ? 0.01 : digits === 2 ? 0.1 : 0.0001;
    const stopPips = stopDist / pipSize;
    riskAmount += stopPips * pipValue * p.volume;
  }
  return (riskAmount / equity) * 100;
}

/** Effective leverage = sum(|notional|) / equity. Notional = price × volume × contractSize. */
export function effectiveLeverage(positions: Mt5Position[], pairs: PairConfig[], equity: number): number {
  if (equity <= 0) return 0;
  let notional = 0;
  for (const p of positions) {
    const pair = pairs.find((x) => x.symbol === p.symbol);
    // contract size: forex majors = 100,000 units; XAU = 100 oz; JPY = 100,000 units.
    const contractSize = pair?.symbol?.startsWith("XAU") ? 100 : 100000;
    notional += p.openPrice * p.volume * contractSize;
  }
  return notional / equity;
}

/** Margin usage % from account info. */
export function marginUsagePct(account: Mt5Account | null): number {
  if (!account || account.equity <= 0) return 0;
  return (account.margin / account.equity) * 100;
}

/** Drawdown ladder multiplier: 1 normal, 0.5 after -5%, 0.25 after -10% from peak. */
export function sizeMultiplier(drawdownFromPeakPct: number, cfg: RiskConfig): number {
  if (drawdownFromPeakPct <= cfg.ddMinPct) return 0.25;
  if (drawdownFromPeakPct <= cfg.ddHalvePct) return 0.5;
  return 1;
}

/**
 * Compute full risk status. Uses today's realized P&L from closed trades (UTC day)
 * and weekly P&L from the last Monday UTC.
 */
export async function computeRiskStatus(
  account: Mt5Account | null,
  positions: Mt5Position[],
  pairs: PairConfig[],
  cfg: RiskConfig
): Promise<RiskStatus> {
  const equity = account?.equity ?? 0;
  const balance = account?.balance ?? 0;

  const todayKey = todayUtcKey();
  const weekKey = weekStartUtcKey();

  const todayTrades = await db.trade.findMany({
    where: { status: "CLOSED", closeTime: { gte: new Date(todayKey + "T00:00:00Z") } },
  });
  const weekStart = new Date(weekKey + "T00:00:00Z");
  const weekTrades = await db.trade.findMany({
    where: { status: "CLOSED", closeTime: { gte: weekStart } },
  });

  const dailyPnl = todayTrades.reduce((s, t) => s + (t.profit ?? 0), 0);
  const weeklyPnl = weekTrades.reduce((s, t) => s + (t.profit ?? 0), 0);

  // daily stats row (start equity, peak)
  let startEquity = balance - dailyPnl;
  if (startEquity <= 0) startEquity = equity;
  const todayStat = await db.dailyStats.findUnique({ where: { date: todayKey } });
  if (todayStat && todayStat.startEquity > 0) startEquity = todayStat.startEquity;
  else {
    await db.dailyStats.upsert({
      where: { date: todayKey },
      create: { date: todayKey, startEquity, peakEquity: equity },
      update: {},
    });
  }

  // update peak equity
  let peakEquity = todayStat?.peakEquity ?? equity;
  if (equity > peakEquity) {
    peakEquity = equity;
    await db.dailyStats.update({ where: { date: todayKey }, data: { peakEquity } }).catch(() => {});
  }

  const dailyPnlPct = startEquity > 0 ? (dailyPnl / startEquity) * 100 : 0;
  const weeklyPnlPct = startEquity > 0 ? (weeklyPnl / startEquity) * 100 : 0;
  const drawdownFromPeakPct = peakEquity > 0 ? ((equity - peakEquity) / peakEquity) * 100 : 0;

  const openRisk = openRiskPct(positions, pairs, equity);
  const lev = effectiveLeverage(positions, pairs, equity);
  const mu = marginUsagePct(account);

  const dailyBlocked = dailyPnlPct <= -cfg.dailyStopPct;
  const weeklyBlocked = weeklyPnlPct <= -cfg.weeklyStopPct;

  // Equity-based auto kill switch: live equity vs day-start equity.
  // Independent of the trade table — works even if trade rows are stale.
  const equityVsStartPct = startEquity > 0 ? ((equity - startEquity) / startEquity) * 100 : 0;
  const equityKillPct = cfg.equityKillEnabled === false ? 0 : (cfg.equityKillPct ?? 3);
  const equityKillTriggered = equityKillPct > 0 && equityVsStartPct <= -equityKillPct;

  // persist blocked flag
  if (dailyBlocked) {
    await db.dailyStats.update({ where: { date: todayKey }, data: { blocked: true } }).catch(() => {});
  }

  return {
    equity,
    balance,
    dailyPnl,
    dailyPnlPct,
    weeklyPnl,
    weeklyPnlPct,
    openRiskPct: openRisk,
    leverageUsed: lev,
    maxLeverage: cfg.maxLeverage,
    marginUsagePct: mu,
    maxMarginUsagePct: cfg.maxMarginUsagePct,
    maxAggregateRiskPct: cfg.maxAggregateRiskPct,
    dailyStopPct: cfg.dailyStopPct,
    weeklyStopPct: cfg.weeklyStopPct,
    ddHalvePct: cfg.ddHalvePct,
    ddMinPct: cfg.ddMinPct,
    dailyBlocked,
    weeklyBlocked,
    drawdownFromPeakPct,
    sizeMultiplier: sizeMultiplier(drawdownFromPeakPct, cfg),
    riskPercent: cfg.riskPercent,
    peakEquity,
    equityVsStartPct,
    equityKillTriggered,
    equityKillPct,
  };
}

/**
 * Pre-trade safety guard. Returns `{ ok, reason, warning }`.
 *
 * `ok: false` blocks the trade with a `reason`. `warning` is a soft notice
 * (e.g. high correlation with an existing position) — the caller may still
 * proceed but should surface the message to the user.
 */
export function preTradeGuard(
  risk: RiskStatus,
  cfg: RiskConfig,
  newLots: number,
  newStopPips: number,
  pipValue: number,
  correlationCtx?: {
    positions: Mt5Position[];
    pairs: PairConfig[];
    newSymbol: string;
    newSide: OrderSide;
  }
): { ok: boolean; reason: string | null; warning?: string | null } {
  if (risk.dailyBlocked) return { ok: false, reason: `Daily stop hit (-${cfg.dailyStopPct}%). Trading blocked until next day.` };
  if (risk.weeklyBlocked) return { ok: false, reason: `Weekly stop hit (-${cfg.weeklyStopPct}%). Trading blocked until next week.` };
  const newRiskPct = (newStopPips * pipValue * newLots / Math.max(risk.equity, 1)) * 100;
  if (risk.openRiskPct + newRiskPct > cfg.maxAggregateRiskPct) {
    return { ok: false, reason: `Aggregate open risk would exceed ${cfg.maxAggregateRiskPct}% (current ${risk.openRiskPct.toFixed(2)}%, +${newRiskPct.toFixed(2)}%).` };
  }
  if (risk.leverageUsed > cfg.maxLeverage) {
    return { ok: false, reason: `Effective leverage ${risk.leverageUsed.toFixed(1)}x exceeds max ${cfg.maxLeverage}x.` };
  }
  if (risk.marginUsagePct > cfg.maxMarginUsagePct) {
    return { ok: false, reason: `Margin usage ${risk.marginUsagePct.toFixed(1)}% exceeds max ${cfg.maxMarginUsagePct}%.` };
  }
  // Soft correlation warning (does not block).
  let warning: string | null = null;
  if (correlationCtx) {
    warning = correlationWarning(
      correlationCtx.positions,
      correlationCtx.newSymbol,
      correlationCtx.newSide,
      correlationCtx.pairs
    );
  }
  return { ok: true, reason: null, warning };
}

/** Apply drawdown ladder multiplier to a base lot size. */
export function applyLadder(lots: number, multiplier: number): number {
  const adj = lots * multiplier;
  return Math.max(0.01, Math.round(adj * 100) / 100);
}
