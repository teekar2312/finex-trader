import type { SpreadCheck } from "@/types";

/**
 * Spread guard for scalping.
 *
 * A scalper's edge is easily wiped out by a wide spread: if the spread costs
 * more than a fraction of the target profit, the trade is a losing proposition
 * before it even opens. This module computes the current spread in pips and
 * blocks entries above the configured threshold.
 *
 * Default policy: spread must be <= 30% of the pair's target profit (in pips).
 * Example: XAUUSD target 25 pips -> max allowed spread 7.5 pips ($0.75).
 */

/** Pip size from the symbol's digit count (5-digit forex, 3-digit JPY, 2-digit gold). */
export function pipSizeForDigits(digits: number): number {
  if (digits === 3) return 0.01;
  if (digits === 2) return 0.1;
  return 0.0001;
}

export function checkSpread(params: {
  bid: number;
  ask: number;
  digits: number;
  targetPips: number;
  /** Max spread as % of target pips. 0 or undefined = disabled (always ok). */
  maxSpreadPctOfTarget?: number;
  /** Optional absolute cap in pips (applied in addition to the % rule). */
  maxSpreadPips?: number;
}): SpreadCheck {
  const { bid, ask, digits, targetPips } = params;
  const pipSize = pipSizeForDigits(digits);
  const spreadPips = ask > bid ? (ask - bid) / pipSize : 0;

  const pctLimit = params.maxSpreadPctOfTarget ?? 0;
  const pctCap = pctLimit > 0 ? (targetPips * pctLimit) / 100 : Infinity;
  const absCap = params.maxSpreadPips && params.maxSpreadPips > 0 ? params.maxSpreadPips : Infinity;
  const maxAllowedPips = Math.min(pctCap, absCap);

  // Disabled when no limit configured.
  if (!Number.isFinite(maxAllowedPips)) {
    return { ok: true, spreadPips: round1(spreadPips), maxAllowedPips: Infinity };
  }

  if (spreadPips > maxAllowedPips) {
    return {
      ok: false,
      spreadPips: round1(spreadPips),
      maxAllowedPips: round1(maxAllowedPips),
      reason:
        `Spread too wide: ${round1(spreadPips)} pips vs max ${round1(maxAllowedPips)} pips ` +
        `(${pctLimit > 0 && pctCap <= absCap ? pctLimit + "% of target" : "hard cap"}). ` +
        `Wait for tighter conditions.`,
    };
  }
  return { ok: true, spreadPips: round1(spreadPips), maxAllowedPips: round1(maxAllowedPips) };
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
